import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.ts';
import { many, one, pool, tx } from './db.ts';
import { HttpError, audit, zId, zName } from './lib.ts';

/** What can be ticked for a user. Everyone signed in can read; 'admin' includes everything. */
export const PERMISSIONS = ['admin', 'purchase', 'use', 'pay', 'lists', 'alerts', 'export'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type User = { id: number; username: string; name: string; permissions: Permission[] };

declare global {
  namespace Express {
    interface Request {
      user: User;
    }
  }
}

export const can = (user: User, p: Permission) => user.permissions.includes('admin') || user.permissions.includes(p);
export function requireCan(user: User, p: Permission) {
  if (!can(user, p)) throw new HttpError(403, "You don't have permission for this");
}
export const allow = (p: Permission): RequestHandler => (req, _res, next) => {
  requireCan(req.user, p);
  next();
};

export const allowAny = (...list: Permission[]): RequestHandler => (req, _res, next) => {
  if (!list.some((p) => can(req.user, p))) throw new HttpError(403, "You don't have permission for this");
  next();
};

const COOKIE = 'clinic_session';
const SESSION_DAYS = 7;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' } as const;

export const requireAuth: RequestHandler = async (req, _res, next) => {
  if (req.user) return next(); // already checked by an earlier router
  const token = req.cookies?.[COOKIE];
  const user =
    typeof token === 'string' &&
    (await one(
      pool,
      `SELECT u.id, u.username, u.name, u.permissions FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
      [hashToken(token)],
    ));
  if (!user) throw new HttpError(401, 'Please sign in');
  req.user = user as User;
  next();
};

const zPassword = z
  .string()
  .min(8, 'Use a password of at least 8 characters')
  .refine((s) => Buffer.byteLength(s) <= 72, 'That password is too long');
const session = (user: User) => ({
  user,
  can: Object.fromEntries(PERMISSIONS.map((p) => [p, can(user, p)])),
});

/* ---- sign in / out ---- */
export const authRouter = Router();

const loginLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.body?.username ?? '').trim().toLowerCase(),
  message: { error: 'Too many failed attempts. Try again in 15 minutes.' },
});
const DUMMY_HASH = bcrypt.hashSync('no such user', 12);

authRouter.post('/login', loginLimit, async (req, res) => {
  const { username, password } = z.object({ username: z.string(), password: z.string() }).parse(req.body);
  const row = await one(pool, 'SELECT * FROM users WHERE username = $1 AND active', [username.trim().toLowerCase()]);
  // Always compare, so response time doesn't reveal which usernames exist.
  const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) throw new HttpError(401, 'Wrong username or password');

  const token = randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
  await pool.query(`INSERT INTO sessions VALUES ($1, $2, now() + $3 * interval '1 day')`, [hashToken(token), row.id, SESSION_DAYS]);
  await audit(pool, row.id, 'login');
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
  res.json(session({ id: row.id, username: row.username, name: row.name, permissions: row.permissions }));
});

authRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string') await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => void res.json(session(req.user)));

authRouter.post('/password', requireAuth, async (req, res) => {
  const body = z.object({ current: z.string(), password: zPassword }).parse(req.body);
  const row = await one(pool, 'SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(body.current, row!.password_hash))) throw new HttpError(400, 'Your current password is wrong');
  const hash = await bcrypt.hash(body.password, 12);
  await tx(async (db) => {
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, hash]);
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, hashToken(req.cookies[COOKIE])]);
    await audit(db, req.user.id, 'password.change');
  });
  res.json({ ok: true });
});

/* ---- user management (admin) ---- */
export const usersRouter = Router();
/** Stored in a fixed order; admin already includes the rest. */
const zPermissions = z.array(z.enum(PERMISSIONS)).transform((list) => (list.includes('admin') ? ['admin' as const] : PERMISSIONS.filter((p) => list.includes(p))));
usersRouter.use(requireAuth, allow('admin'));

usersRouter.get('/', async (_req, res) => {
  res.json(await many(pool, 'SELECT id, username, name, permissions, active, created_at FROM users ORDER BY active DESC, name'));
});

usersRouter.post('/', async (req, res) => {
  const body = z
    .object({
      username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'Username: 3–30 letters, numbers, dot, dash or underscore'),
      name: zName(80),
      permissions: zPermissions.default([]),
      password: zPassword,
    })
    .parse(req.body);
  const hash = await bcrypt.hash(body.password, 12);
  const row = await tx(async (db) => {
    const r = await one(db, 'INSERT INTO users (username, name, permissions, password_hash) VALUES ($1, $2, $3, $4) RETURNING id', [
      body.username, body.name, body.permissions, hash,
    ]);
    await audit(db, req.user.id, 'user.create', { username: body.username, permissions: body.permissions });
    return r;
  });
  res.status(201).json(row);
});

usersRouter.patch('/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const body = z
    .object({ name: zName(80), permissions: zPermissions, active: z.boolean(), password: zPassword })
    .partial()
    .parse(req.body);
  if (id === req.user.id && (body.active === false || (body.permissions && !body.permissions.includes('admin'))))
    throw new HttpError(400, "You can't disable yourself or remove your own admin permission");
  const hash = body.password ? await bcrypt.hash(body.password, 12) : null;
  await tx(async (db) => {
    const row = await one(
      db,
      `UPDATE users SET name = coalesce($2, name), permissions = coalesce($3, permissions), active = coalesce($4, active),
              password_hash = coalesce($5, password_hash) WHERE id = $1 RETURNING username`,
      [id, body.name ?? null, body.permissions ?? null, body.active ?? null, hash],
    );
    if (!row) throw new HttpError(404, 'User not found');
    if (body.active === false || hash) await db.query('DELETE FROM sessions WHERE user_id = $1', [id]);
    const { password, ...safe } = body;
    await audit(db, req.user.id, 'user.update', { username: row.username, ...safe, ...(password && { passwordReset: true }) });
  });
  res.json({ ok: true });
});

export async function ensureAdmin() {
  if (await one(pool, 'SELECT 1 FROM users LIMIT 1')) return;
  const { username, password, name } = config.admin;
  if (password.length < 8) throw new Error('Set ADMIN_PASSWORD (at least 8 characters) in server/.env to create the first admin');
  await pool.query(`INSERT INTO users (username, name, permissions, password_hash) VALUES ($1, $2, '{admin}', $3) ON CONFLICT DO NOTHING`, [
    username, name, await bcrypt.hash(password, 12),
  ]);
  console.log(`Created the first admin: ${username}`);
}

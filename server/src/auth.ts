import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.ts';
import { many, one, pool, tx } from './db.ts';
import { HttpError, audit, zId, zName } from './lib.ts';

export const ROLES = ['admin', 'procurement', 'manager', 'accountant', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export type User = { id: number; username: string; name: string; role: Role };

declare global {
  namespace Express {
    interface Request {
      user: User;
    }
  }
}

/** Who may do what. Everyone signed in can read. */
export const PERMISSIONS = {
  opening: ['admin', 'manager'],
  purchase: ['admin', 'procurement'],
  issue: ['admin', 'manager'],
  wastage: ['admin', 'manager'],
  count: ['admin', 'manager'],
  expense: ['admin', 'accountant'],
  payment: ['admin', 'accountant'],
  materials: ['admin', 'procurement', 'manager'],
  suppliers: ['admin', 'procurement', 'accountant'],
  export: ['admin', 'manager', 'accountant'],
  admin: ['admin'],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (user: User, p: Permission) => (PERMISSIONS[p] as Role[]).includes(user.role);
export function requireCan(user: User, p: Permission) {
  if (!can(user, p)) throw new HttpError(403, "Your role doesn't allow this");
}
export const allow = (p: Permission): RequestHandler => (req, _res, next) => {
  requireCan(req.user, p);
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
      `SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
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
  can: Object.fromEntries((Object.keys(PERMISSIONS) as Permission[]).map((p) => [p, can(user, p)])),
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
  res.json(session({ id: row.id, username: row.username, name: row.name, role: row.role }));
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
usersRouter.use(requireAuth, allow('admin'));

usersRouter.get('/', async (_req, res) => {
  res.json(await many(pool, 'SELECT id, username, name, role, active, created_at FROM users ORDER BY active DESC, name'));
});

usersRouter.post('/', async (req, res) => {
  const body = z
    .object({
      username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'Username: 3–30 letters, numbers, dot, dash or underscore'),
      name: zName(80),
      role: z.enum(ROLES),
      password: zPassword,
    })
    .parse(req.body);
  const hash = await bcrypt.hash(body.password, 12);
  const row = await tx(async (db) => {
    const r = await one(db, 'INSERT INTO users (username, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id', [
      body.username, body.name, body.role, hash,
    ]);
    await audit(db, req.user.id, 'user.create', { username: body.username, role: body.role });
    return r;
  });
  res.status(201).json(row);
});

usersRouter.patch('/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const body = z
    .object({ name: zName(80), role: z.enum(ROLES), active: z.boolean(), password: zPassword })
    .partial()
    .parse(req.body);
  if (id === req.user.id && (body.active === false || (body.role && body.role !== 'admin')))
    throw new HttpError(400, "You can't disable yourself or remove your own admin role");
  const hash = body.password ? await bcrypt.hash(body.password, 12) : null;
  await tx(async (db) => {
    const row = await one(
      db,
      `UPDATE users SET name = coalesce($2, name), role = coalesce($3, role), active = coalesce($4, active),
              password_hash = coalesce($5, password_hash) WHERE id = $1 RETURNING username`,
      [id, body.name ?? null, body.role ?? null, body.active ?? null, hash],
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
  await pool.query(`INSERT INTO users (username, name, role, password_hash) VALUES ($1, $2, 'admin', $3) ON CONFLICT DO NOTHING`, [
    username, name, await bcrypt.hash(password, 12),
  ]);
  console.log(`Created the first admin: ${username}`);
}

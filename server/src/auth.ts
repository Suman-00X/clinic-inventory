import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.ts';
import { many, one, pool, tx } from './db.ts';
import { HttpError, audit, zId, zName } from './lib.ts';

/** The boxes that can be ticked for a user. Everyone signed in can read. */
export const PERMISSIONS = ['purchase', 'use', 'lists', 'alerts', 'export'] as const;
export type Permission = (typeof PERMISSIONS)[number];
/** 'admin' is marked when the user is added (users, audit log, paying bills, correcting anyone's entries); 'view' of the product and supplier lists follows from the ticks. */
export type Access = Permission | 'admin' | 'view';
export type User = { id: number; username: string; name: string; permissions: Permission[]; is_admin: boolean };

declare global {
  namespace Express {
    interface Request {
      user: User;
    }
  }
}

type Rights = Pick<User, 'permissions' | 'is_admin'>;
export const can = ({ permissions: has, is_admin }: Rights, p: Access) =>
  p === 'admin' ? is_admin : p === 'view' ? has.includes('purchase') || has.includes('lists') : has.includes(p);
/** The name for a combination of ticks. 'Admin*' has every tick, but is not an admin. */
export const roleOf = ({ permissions: has, is_admin }: { permissions: readonly string[]; is_admin: boolean }) =>
  is_admin ? 'Admin'
  : PERMISSIONS.every((p) => has.includes(p)) ? 'Admin*'
  : has.some((p) => ['lists', 'alerts', 'export'].includes(p)) ? 'Manager'
  : has.includes('purchase') ? (has.includes('use') ? 'Storekeeper' : 'Purchaser')
  : has.includes('use') ? 'Staff' : 'Read only';
export function requireCan(user: User, p: Access) {
  if (!can(user, p)) throw new HttpError(403, "You don't have permission for this");
}
export const allow = (p: Access): RequestHandler => (req, _res, next) => {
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
      `SELECT u.id, u.username, u.name, u.permissions, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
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
const session = async (user: User) => ({
  hospital: (await one(pool, 'SELECT hospital_name FROM settings', []))!.hospital_name as string,
  user: { ...user, role: roleOf(user) },
  can: Object.fromEntries(([...PERMISSIONS, 'admin', 'view'] as const).map((p) => [p, can(user, p)])),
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
  res.json(await session({ id: row.id, username: row.username, name: row.name, permissions: row.permissions, is_admin: row.is_admin }));
});

authRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string') await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res) => void res.json(await session(req.user)));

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

/* ---- settings (admin) ---- */
authRouter.put('/hospital', requireAuth, allow('admin'), async (req, res) => {
  const { name } = z.object({ name: z.string().trim().max(80) }).parse(req.body);
  await tx(async (db) => {
    await db.query('UPDATE settings SET hospital_name = $1', [name]);
    await audit(db, req.user.id, 'settings.update', { organisation: name });
  });
  res.json({ ok: true });
});

/* ---- user management (admin) ---- */
export const usersRouter = Router();
/** Stored in a fixed order. */
const zPermissions = z.array(z.enum(PERMISSIONS)).transform((list) => PERMISSIONS.filter((p) => list.includes(p)));
usersRouter.use(requireAuth, allow('admin'));

usersRouter.get('/', async (_req, res) => {
  const users = await many(pool, 'SELECT id, username, name, permissions, is_admin, active, created_at FROM users ORDER BY active DESC, is_admin DESC, name');
  res.json(users.map((u) => ({ ...u, role: roleOf(u as User) })));
});

usersRouter.post('/', async (req, res) => {
  const body = z
    .object({
      username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'Username: 3–30 letters, numbers, dot, dash or underscore'),
      name: zName(80),
      permissions: zPermissions.default([]),
      is_admin: z.boolean().default(false),
      password: zPassword,
    })
    .parse(req.body);
  const permissions = body.is_admin ? [...PERMISSIONS] : body.permissions;
  const hash = await bcrypt.hash(body.password, 12);
  const row = await tx(async (db) => {
    const r = await one(db, 'INSERT INTO users (username, name, permissions, password_hash, is_admin) VALUES ($1, $2, $3, $4, $5) RETURNING id, is_admin', [
      body.username, body.name, permissions, hash, body.is_admin,
    ]);
    await audit(db, req.user.id, 'user.create', { username: body.username, ...(body.is_admin ? { admin: true } : { permissions }) });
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
  if (id === req.user.id && body.active === false) throw new HttpError(400, "You can't disable yourself, because the app always needs an admin");
  const hash = body.password ? await bcrypt.hash(body.password, 12) : null;
  await tx(async (db) => {
    if (body.permissions && (await one(db, 'SELECT 1 FROM users WHERE id = $1 AND is_admin', [id]))) throw new HttpError(400, "An admin's permissions can't be changed");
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
  await pool.query(`INSERT INTO users (username, name, permissions, password_hash, is_admin) VALUES ($1, $2, $4, $3, true) ON CONFLICT DO NOTHING`, [
    username, name, await bcrypt.hash(password, 12), [...PERMISSIONS],
  ]);
  console.log(`Created the first admin: ${username}`);
}

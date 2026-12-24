import { Router } from 'express';
import { z } from 'zod';
import { allow, requireAuth } from './auth.ts';
import { many, one, pool } from './db.ts';
import { facets, parseRange, zId } from './lib.ts';

export const alertsRouter = Router();
alertsRouter.use(requireAuth, allow('alerts'));

/** Two things worth knowing: a price per unit that changed, and a saved transaction that was corrected. $1 is the reader. */
const EVENTS = `
  SELECT * FROM (
    SELECT CASE WHEN p.price > p.previous THEN 'higher' ELSE 'lower' END AS kind, 'p' || p.id AS key, e.created_at AS at, p.id AS entry_id, p.serial, NULL::int AS seq,
           p.material_id, m.name, m.unit, p.day, p.qty, p.previous, p.price, NULL::bigint AS amount, NULL AS reason, e.created_by AS user_id, 'purchase' AS type, m.category_id, e.supplier_id
      FROM price_history p JOIN entries e ON e.id = p.id JOIN materials m ON m.id = p.material_id WHERE p.price <> p.previous
    UNION ALL
    SELECT 'changed', 'a' || a.id, a.created_at, e.id, e.serial, a.seq, e.material_id, m.name, m.unit, a.adj_date,
           a.qty * CASE a.kind WHEN 'reversal' THEN -1 ELSE 1 END, NULL, NULL, a.amount * CASE a.kind WHEN 'reversal' THEN -1 ELSE 1 END, a.reason, a.created_by, e.type, m.category_id, e.supplier_id
      FROM adjustments a JOIN entries e ON e.id = a.entry_id JOIN materials m ON m.id = e.material_id
  ) x`;
/** New since the reader last opened Alerts. What they did themselves is never news to them. */
const UNREAD = `(x.at > (SELECT alerts_seen_at FROM users WHERE id = $1) AND x.user_id <> $1)`;

alertsRouter.get('/count', async (req, res) => {
  res.json(await one(pool, `SELECT count(*) AS unread FROM (${EVENTS} WHERE ${UNREAD}) n`, [req.user.id]));
});

alertsRouter.get('/', async (req, res) => {
  const { from, to } = parseRange(req.query);
  const f = z.object({ kind: z.enum(['higher', 'lower', 'changed']).optional(), material: zId.optional(), category: zId.optional(), supplier: zId.optional(), by: zId.optional(), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
  const where = `($2::date IS NULL OR x.day >= $2) AND ($3::date IS NULL OR x.day <= $3) AND ($4::bigint IS NULL OR x.material_id = $4)
    AND ($5::bigint IS NULL OR x.category_id = $5) AND ($6::bigint IS NULL OR x.supplier_id = $6) AND ($7::bigint IS NULL OR x.user_id = $7)`;
  const params = [req.user.id, from ?? null, to ?? null, f.material ?? null, f.category ?? null, f.supplier ?? null, f.by ?? null];
  const [rows, counts, clock, combos] = await Promise.all([
    many(
      pool,
      `SELECT x.*, u.name AS user_name, ${UNREAD} AS unread FROM (${EVENTS}) x JOIN users u ON u.id = x.user_id
        WHERE ${where} AND ($8::text IS NULL OR x.kind = $8) ORDER BY x.at DESC, x.key DESC LIMIT 31 OFFSET $9`,
      [...params, f.kind ?? null, f.offset],
    ),
    one(
      pool,
      `SELECT count(*) FILTER (WHERE kind = 'higher') AS higher, count(*) FILTER (WHERE kind = 'lower') AS lower, count(*) FILTER (WHERE kind = 'changed') AS changed,
              count(*) FILTER (WHERE ${UNREAD}) AS unread FROM (${EVENTS}) x WHERE ${where}`,
      params,
    ),
    one(pool, 'SELECT now()::text AS now', []),
    many(pool, `SELECT DISTINCT x.kind, x.material_id, x.category_id, x.supplier_id, x.user_id FROM (${EVENTS}) x WHERE ($1::date IS NULL OR x.day >= $1) AND ($2::date IS NULL OR x.day <= $2)`, params.slice(1, 3)),
  ]);
  const items = rows.slice(0, 30);
  // The prices leading up to each change, for its small chart.
  const ids = [...new Set(items.filter((r) => r.price !== null).map((r) => r.material_id))];
  const history = ids.length ? await many(pool, 'SELECT id, material_id, price FROM price_history WHERE material_id = ANY ($1) ORDER BY day, serial', [ids]) : [];
  for (const r of items) {
    if (r.price === null) continue;
    const own = history.filter((h) => h.material_id === r.material_id);
    r.trend = own.slice(0, own.findIndex((h) => h.id === r.entry_id) + 1).slice(-8).map((h) => h.price);
  }
  res.json({
    items, counts,
    facets: facets(combos, { kind: (r) => [r.kind], material: (r) => [r.material_id], category: (r) => [r.category_id], supplier: (r) => [r.supplier_id], by: (r) => [r.user_id] }, f),
    more: rows.length > 30, now: clock!.now });
});

/** `at` is when the reader's list was made, so anything newer stays unread. */
alertsRouter.post('/seen', async (req, res) => {
  const { at } = z.object({ at: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid time') }).parse(req.body);
  await pool.query('UPDATE users SET alerts_seen_at = greatest(alerts_seen_at, least($2::timestamptz, now())) WHERE id = $1', [req.user.id, at]);
  res.json({ ok: true });
});

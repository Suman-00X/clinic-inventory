import { Router } from 'express';
import { z } from 'zod';
import { unreadAlerts } from './alerts.ts';
import { allow, can, requireAuth } from './auth.ts';
import { many, one, pool, tx } from './db.ts';
import { config } from './config.ts';
import { HttpError, audit, facets, like, pageOf, parseRange, today, type DateRange, zDir, zId, zName, zPage, zQty, zText } from './lib.ts';

export const mastersRouter = Router();
mastersRouter.use(requireAuth);

/**
 * Asked once a minute by every open page. `version` differs whenever anything was saved (every save writes to the audit log) or a new day began,
 * so pages can keep what they have loaded until it does. The last 50 ids are compared, not just the newest, as saves can finish out of order.
 */
mastersRouter.get('/changes', async (req, res) => {
  const [log, unread] = await Promise.all([
    one(pool, 'SELECT md5(string_agg(id::text, $1)) AS ids FROM (SELECT id FROM audit_log ORDER BY id DESC LIMIT 50) x', [',']),
    can(req.user, 'alerts') ? unreadAlerts(req.user.id) : 0,
  ]);
  res.json({ version: `${today()} ${log!.ids}`, unread });
});

/** Everything the dropdowns need. */
mastersRouter.get('/meta', async (_req, res) => {
  const [categories, materials, suppliers, reasons, people, prices] = await Promise.all([
    many(pool, 'SELECT * FROM categories ORDER BY stocked DESC, name'),
    many(pool, 'SELECT * FROM materials ORDER BY name'),
    many(pool, 'SELECT * FROM suppliers ORDER BY name'),
    many(pool, 'SELECT * FROM use_reasons ORDER BY id'),
    many(pool, 'SELECT id, name FROM users ORDER BY active DESC, name'),
    many(pool, 'SELECT DISTINCT ON (material_id) material_id, price, day FROM price_history ORDER BY material_id, day DESC, serial DESC'),
  ]);
  const last = new Map(prices.map((p) => [p.material_id, p]));
  res.json({ today: today(), categories, reasons, people, materials: materials.map((m) => ({ ...m, last_price: last.get(m.id)?.price ?? null, last_bought: last.get(m.id)?.day ?? null })), suppliers });
});

/* ---- stock ---- */
export const LOT_VALUE = `CASE WHEN s.net_qty > 0 THEN round(l.on_hand * s.net_amount / s.net_qty) ELSE 0 END`;

/** Dates only affect moved_in and moved_out, which are net of corrections; the rest is stock as it is now. */
export const stockList = (range: DateRange = {}) =>
  many(
    pool,
    `SELECT m.id, m.name, m.unit, m.min_stock, m.track_expiry, m.active, m.category_id, c.name AS category,
            coalesce(sum(l.on_hand), 0) AS on_hand,
            coalesce(sum(l.on_hand) FILTER (WHERE l.expiry < $1), 0) AS expired,
            coalesce(sum(${LOT_VALUE}), 0) AS value,
            min(l.expiry) FILTER (WHERE l.on_hand > 0) AS next_expiry,
            coalesce(max(v.moved_in), 0) AS moved_in, coalesce(max(v.moved_out), 0) AS moved_out
       FROM materials m JOIN categories c ON c.id = m.category_id AND c.stocked
       LEFT JOIN (SELECT material_id, sum(qty) FILTER (WHERE type IN ('opening', 'purchase', 'count_in')) AS moved_in,
                         sum(qty) FILTER (WHERE type = 'use') AS moved_out
                    FROM ledger WHERE day BETWEEN $2 AND $3 GROUP BY material_id) v ON v.material_id = m.id
       LEFT JOIN lots l ON l.material_id = m.id LEFT JOIN entries s ON s.id = l.source_id
      GROUP BY m.id, c.name ORDER BY m.name`,
    [today(), range.from ?? '-infinity', range.to ?? 'infinity'],
  );

mastersRouter.get('/stock', async (req, res) => void res.json(await stockList(parseRange(req.query))));

mastersRouter.get('/stock/:id/lots', async (req, res) => {
  res.json(
    await many(
      pool,
      `SELECT l.id, l.expiry, l.on_hand, ${LOT_VALUE} AS value, s.id AS source_id, s.serial,
              s.entry_date AS received, s.supplier_id, sp.name AS supplier
         FROM lots l JOIN entries s ON s.id = l.source_id LEFT JOIN suppliers sp ON sp.id = s.supplier_id
        WHERE l.material_id = $1 AND l.on_hand > 0 ORDER BY l.expiry NULLS LAST, s.entry_date, l.id`,
      [zId.parse(req.params.id)],
    ),
  );
});

/* ---- one product: its price each time it was bought ---- */
mastersRouter.get('/products/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const [product, history] = await Promise.all([
    one(
      pool,
      `SELECT m.*, c.name AS category, coalesce((SELECT sum(on_hand) FROM lots WHERE material_id = m.id), 0) AS on_hand,
              coalesce((SELECT sum(qty) FROM ledger WHERE material_id = m.id AND type IN ('opening', 'purchase', 'count_in')), 0) AS added,
              coalesce((SELECT sum(qty) FROM ledger WHERE material_id = m.id AND type = 'use'), 0) AS used
         FROM materials m JOIN categories c ON c.id = m.category_id WHERE m.id = $1`,
      [id],
    ),
    many(pool, `SELECT p.*, s.name AS supplier FROM price_history p JOIN suppliers s ON s.id = p.supplier_id WHERE material_id = $1 ORDER BY day, serial`, [id]),
  ]);
  if (!product) throw new HttpError(404, 'Product not found');
  res.json({ product, history });
});

/* ---- suppliers, with what was bought from them ---- */
export const supplierList = (range: DateRange = {}) =>
  many(
    pool,
    `SELECT s.*, coalesce(l.purchased, 0) AS purchased, coalesce(l.bills, 0) AS bills, l.last_on
       FROM suppliers s
       LEFT JOIN (SELECT l.supplier_id, sum(l.amount) AS purchased, count(DISTINCT e.bill_id) AS bills, max(e.entry_date) AS last_on
                    FROM ledger l JOIN entries e ON e.id = l.entry_id WHERE l.type = 'purchase' AND l.day BETWEEN $1 AND $2 GROUP BY 1) l ON l.supplier_id = s.id
      ORDER BY s.name`,
    [range.from ?? '-infinity', range.to ?? 'infinity'],
  );
mastersRouter.get('/suppliers', allow('view'), async (req, res) => void res.json(await supplierList(parseRange(req.query))));

/* ---- create / edit ---- */
const zCategory = z.object({
  name: zName(),
  stocked: z.boolean().default(true),
  active: z.boolean().default(true),
});
const zMaterial = z.object({
  name: zName(),
  category_id: zId,
  unit: zText(20), // needed only for what is kept in the inventory
  min_stock: zQty.default(0),
  track_expiry: z.boolean().default(false),
  active: z.boolean().default(true),
});
const zSupplier = z.object({
  name: zName(),
  phone: zText(20),
  gstin: zText(15),
  address: zText(300),
  active: z.boolean().default(true),
});

const zReason = z.object({ name: zName(60), allow_expired: z.boolean().default(true), active: z.boolean().default(true) });

/** Anyone who makes the entries can add to the lists; changing or deleting what is there needs 'lists'. */
function crud(table: 'categories' | 'materials' | 'suppliers' | 'use_reasons', path: string, schema: z.ZodObject, create: 'purchase' | 'use') {
  const write = async (userId: number, id: number | null, input: unknown) => {
    const current = id ? await one(pool, `SELECT * FROM ${table} WHERE id = $1`, [id]) : undefined;
    // Entries depend on these, so they are fixed once created.
    const fixed = !current ? {} : table === 'categories' ? { stocked: current.stocked } : table === 'use_reasons' ? { allow_expired: current.allow_expired } : {};
    const body = schema.parse({ ...(input as object), ...fixed }) as Record<string, unknown>;
    // Column names come from the schema above, never from the request.
    const cols = Object.keys(schema.shape);
    const vals = cols.map((c) => body[c]);
    return tx(async (db) => {
      if (table === 'materials') {
        const cat = await one(db, 'SELECT stocked FROM categories WHERE id = $1', [body.category_id]);
        if (!cat) throw new HttpError(400, 'Choose a category');
        if (cat.stocked && !body.unit) throw new HttpError(400, 'Enter the unit, such as strip or box');
        if (!cat.stocked) Object.assign(body, { unit: null, min_stock: 0, track_expiry: false });
        const old = current && (await one(db, 'SELECT stocked FROM categories WHERE id = $1', [current.category_id]));
        if (old && old.stocked !== cat.stocked) throw new HttpError(400, "A product can't move between the inventory and other expenses");
        vals.splice(0, vals.length, ...cols.map((c) => body[c]));
      }
      const row = id
        ? await one(db, `UPDATE ${table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...vals])
        : await one(db, `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, vals);
      if (!row) throw new HttpError(404, 'Not found');
      await audit(db, userId, `${table}.${id ? 'update' : 'create'}`, row);
      return row;
    });
  };
  mastersRouter.post(`/${path}`, allow(create), async (req, res) => void res.status(201).json(await write(req.user.id, null, req.body)));
  mastersRouter.put(`/${path}/:id`, allow('lists'), async (req, res) =>
    void res.json(await write(req.user.id, zId.parse(req.params.id), req.body)));
  // The database refuses if anything refers to it, so only unused ones can go.
  mastersRouter.delete(`/${path}/:id`, allow('lists'), async (req, res) => {
    await tx(async (db) => {
      const row = await one(db, `DELETE FROM ${table} WHERE id = $1 RETURNING *`, [zId.parse(req.params.id)]);
      if (!row) throw new HttpError(404, 'Not found');
      await audit(db, req.user.id, `${table}.delete`, row);
    });
    res.json({ ok: true });
  });
}
crud('categories', 'categories', zCategory, 'purchase');
crud('materials', 'materials', zMaterial, 'purchase');
crud('suppliers', 'suppliers', zSupplier, 'purchase');
crud('use_reasons', 'reasons', zReason, 'use');

/** Corrections that took something away used to be logged under this name. */
const OLD_NAME = 'entry.reversal';
mastersRouter.get('/audit', allow('admin'), async (req, res) => {
  const { from, to } = parseRange(req.query);
  const f = z.object({ page: zPage, sort: z.enum(['when']).default('when'), dir: zDir, user: zId.optional(), action: z.string().max(60).optional(), q: z.string().trim().max(60).optional() }).parse(req.query);
  const base = `($1::date IS NULL OR a.created_at >= $1::date::timestamp AT TIME ZONE $3) AND ($2::date IS NULL OR a.created_at < ($2::date + 1)::timestamp AT TIME ZONE $3)
    AND ($4::text IS NULL OR a.detail::text ILIKE $4)`;
  const params = [from ?? null, to ?? null, config.timezone, f.q ? like(f.q) : null];
  const listed = `WHERE ${base} AND ($5::bigint IS NULL OR a.user_id = $5) AND ($6::text[] IS NULL OR a.action = ANY ($6))`;
  const all = [...params, f.user ?? null, f.action === 'entry.correction' ? [f.action, OLD_NAME] : f.action ? [f.action] : null];
  const [rows, count, combos] = await Promise.all([
    many(pool, `SELECT a.id, a.action, a.detail, a.created_at, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ${listed} ORDER BY a.id ${f.dir} ${pageOf(f.page)}`, all),
    one(pool, `SELECT count(*) AS total FROM audit_log a ${listed}`, all),
    many(pool, `SELECT DISTINCT a.user_id, a.action FROM audit_log a WHERE ${base}`, params),
  ]);
  for (const r of [...rows, ...combos]) if (r.action === OLD_NAME) r.action = 'entry.correction';
  res.json({ items: rows, total: count!.total, facets: facets(combos, { user: (r) => [r.user_id], action: (r) => [r.action] }, f) });
});

import { Router } from 'express';
import { z } from 'zod';
import { allow, allowAny, requireAuth } from './auth.ts';
import { many, one, pool, tx } from './db.ts';
import { config } from './config.ts';
import { HttpError, audit, parseRange, today, type DateRange, zId, zName, zQty, zText } from './lib.ts';

export const mastersRouter = Router();
mastersRouter.use(requireAuth);

/** Everything the dropdowns need. */
mastersRouter.get('/meta', async (_req, res) => {
  const [categories, materials, suppliers, parties, reasons, prices] = await Promise.all([
    many(pool, 'SELECT * FROM categories ORDER BY stocked DESC, name'),
    many(pool, 'SELECT * FROM materials ORDER BY name'),
    many(pool, 'SELECT * FROM suppliers ORDER BY name'),
    many(pool, `SELECT party FROM entries WHERE type = 'use' AND party IS NOT NULL GROUP BY party ORDER BY max(id) DESC LIMIT 100`),
    many(pool, 'SELECT * FROM use_reasons ORDER BY id'),
    many(pool, 'SELECT DISTINCT ON (material_id) material_id, price, day FROM price_history ORDER BY material_id, day DESC, serial DESC'),
  ]);
  const last = new Map(prices.map((p) => [p.material_id, p]));
  res.json({ today: today(), categories, reasons, materials: materials.map((m) => ({ ...m, last_price: last.get(m.id)?.price ?? null, last_bought: last.get(m.id)?.day ?? null })), suppliers, parties: parties.map((p) => p.party) });
});

/* ---- stock ---- */
export const LOT_VALUE = `CASE WHEN s.net_qty > 0 THEN round(l.on_hand * s.net_amount / s.net_qty) ELSE 0 END`;

/** Dates only affect moved_in and moved_out, which are net of reversals; the rest is stock as it is now. */
export const stockList = (range: DateRange = {}) =>
  many(
    pool,
    `SELECT m.id, m.name, m.unit, m.min_stock, m.track_expiry, m.active, m.category_id, c.name AS category,
            coalesce(sum(l.on_hand), 0) AS on_hand,
            coalesce(sum(l.on_hand) FILTER (WHERE l.expiry < $1), 0) AS expired,
            coalesce(sum(${LOT_VALUE}), 0) AS value,
            min(l.expiry) FILTER (WHERE l.on_hand > 0) AS next_expiry,
            coalesce(max(v.moved_in), 0) AS moved_in, coalesce(max(v.moved_out), 0) AS moved_out
       FROM materials m JOIN categories c ON c.id = m.category_id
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
      `SELECT l.id, l.batch_no, l.expiry, l.on_hand, ${LOT_VALUE} AS value, s.id AS source_id, s.serial,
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

/* ---- price alerts: bought for more or less than the time before ---- */
mastersRouter.get('/alerts', allow('alerts'), async (req, res) => {
  const { from, to } = parseRange(req.query);
  const f = z.object({ change: z.enum(['higher', 'lower']).optional(), material: zId.optional(), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
  const rows = await many(
    pool,
    `SELECT p.*, m.name AS material, m.unit, s.name AS supplier FROM price_history p JOIN materials m ON m.id = p.material_id JOIN suppliers s ON s.id = p.supplier_id
      WHERE p.price <> p.previous AND ($1::date IS NULL OR p.day >= $1) AND ($2::date IS NULL OR p.day <= $2)
        AND ($3::text IS NULL OR ($3 = 'higher') = (p.price > p.previous)) AND ($4::bigint IS NULL OR p.material_id = $4)
      ORDER BY p.day DESC, p.serial DESC LIMIT 51 OFFSET $5`,
    [from ?? null, to ?? null, f.change ?? null, f.material ?? null, f.offset],
  );
  res.json({ items: rows.slice(0, 50), more: rows.length > 50 });
});

/* ---- suppliers, with what was bought, paid and is still due ---- */
/** Dates limit purchased and paid; due is always the full balance today. */
export const supplierDues = (range: DateRange = {}) =>
  many(
    pool,
    `SELECT s.*, coalesce(l.purchased, 0) AS purchased, coalesce(b.paid, 0) AS paid, coalesce(b.due, 0) AS due
       FROM suppliers s
       LEFT JOIN (SELECT supplier_id, sum(amount) AS purchased FROM ledger WHERE type = 'purchase' AND day BETWEEN $1 AND $2 GROUP BY 1) l ON l.supplier_id = s.id
       LEFT JOIN (SELECT supplier_id, sum(due) AS due, sum(paid_amount) FILTER (WHERE paid_on BETWEEN $1 AND $2) AS paid FROM bill_totals GROUP BY 1) b ON b.supplier_id = s.id
      ORDER BY due DESC, s.name`,
    [range.from ?? '-infinity', range.to ?? 'infinity'],
  );
mastersRouter.get('/suppliers', allow('lists'), async (req, res) => void res.json(await supplierDues(parseRange(req.query))));

/* ---- create / edit ---- */
const zCategory = z.object({
  name: zName(),
  stocked: z.boolean().default(true),
  proof_required: z.boolean().default(false),
  active: z.boolean().default(true),
});
const zMaterial = z.object({
  name: zName(),
  category_id: zId,
  unit: zName(20),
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

/** Anyone who makes the entries can add to the lists; changing what is there needs its own permission. */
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
        const cat = await one(db, `SELECT 1 FROM categories WHERE id = $1 AND stocked`, [body.category_id]);
        if (!cat) throw new HttpError(400, 'Choose a category');
      }
      const row = id
        ? await one(db, `UPDATE ${table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...vals])
        : await one(db, `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, vals);
      if (!row) throw new HttpError(404, 'Not found');
      await audit(db, userId, `${table}.${id ? 'update' : 'create'}`, row);
      return row;
    });
  };
  mastersRouter.post(`/${path}`, allowAny(create, 'lists'), async (req, res) => void res.status(201).json(await write(req.user.id, null, req.body)));
  mastersRouter.put(`/${path}/:id`, allow('lists'), async (req, res) =>
    void res.json(await write(req.user.id, zId.parse(req.params.id), req.body)));
}
crud('categories', 'categories', zCategory, 'purchase');
crud('materials', 'materials', zMaterial, 'purchase');
crud('suppliers', 'suppliers', zSupplier, 'purchase');
crud('use_reasons', 'reasons', zReason, 'use');

mastersRouter.get('/audit', allow('admin'), async (req, res) => {
  const { from, to } = parseRange(req.query);
  const before = req.query.before ? zId.parse(req.query.before) : null;
  res.json(
    await many(
      pool,
      `SELECT a.id, a.action, a.detail, a.created_at, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
        WHERE ($1::bigint IS NULL OR a.id < $1)
          AND ($2::date IS NULL OR a.created_at >= $2::date::timestamp AT TIME ZONE $4)
          AND ($3::date IS NULL OR a.created_at < ($3::date + 1)::timestamp AT TIME ZONE $4)
        ORDER BY a.id DESC LIMIT 50`,
      [before, from ?? null, to ?? null, config.timezone],
    ),
  );
});

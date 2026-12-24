import { Router } from 'express';
import { z } from 'zod';
import { allow, requireAuth } from './auth.ts';
import { many, one, pool, tx } from './db.ts';
import { config } from './config.ts';
import { HttpError, audit, parseRange, today, type DateRange, zId, zName, zQty, zText } from './lib.ts';

export const mastersRouter = Router();
mastersRouter.use(requireAuth);

/** Everything the dropdowns need. */
mastersRouter.get('/meta', async (_req, res) => {
  const [categories, materials, suppliers, parties] = await Promise.all([
    many(pool, 'SELECT * FROM categories ORDER BY kind, id'),
    many(pool, 'SELECT * FROM materials ORDER BY name'),
    many(pool, 'SELECT * FROM suppliers ORDER BY name'),
    many(pool, `SELECT party FROM entries WHERE party IS NOT NULL GROUP BY party ORDER BY max(id) DESC LIMIT 100`),
  ]);
  res.json({ today: today(), categories, materials, suppliers, parties: parties.map((p) => p.party) });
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
                         sum(qty) FILTER (WHERE type IN ('issue', 'wastage', 'count_out')) AS moved_out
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
              s.entry_date AS received, sp.name AS supplier
         FROM lots l JOIN entries s ON s.id = l.source_id LEFT JOIN suppliers sp ON sp.id = s.supplier_id
        WHERE l.material_id = $1 AND l.on_hand > 0 ORDER BY l.expiry NULLS LAST, s.entry_date, l.id`,
      [zId.parse(req.params.id)],
    ),
  );
});

/* ---- supplier dues: net purchases minus net payments ---- */
/** Dates limit purchased and paid; due is always the full balance today. */
export const supplierDues = (range: DateRange = {}) =>
  many(
    pool,
    `SELECT s.*, coalesce(sum(l.amount) FILTER (WHERE l.type = 'purchase' AND l.day BETWEEN $1 AND $2), 0) AS purchased,
            coalesce(sum(l.amount) FILTER (WHERE l.type = 'payment' AND l.day BETWEEN $1 AND $2), 0) AS paid,
            coalesce(sum(CASE l.type WHEN 'purchase' THEN l.amount WHEN 'payment' THEN -l.amount END), 0) AS due
       FROM suppliers s LEFT JOIN ledger l ON l.supplier_id = s.id GROUP BY s.id ORDER BY due DESC, s.name`,
    [range.from ?? '-infinity', range.to ?? 'infinity'],
  );
mastersRouter.get('/suppliers', async (req, res) => void res.json(await supplierDues(parseRange(req.query))));

/* ---- create / edit ---- */
const zCategory = z.object({
  kind: z.enum(['material', 'expense']),
  name: zName(),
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

function crud(table: 'categories' | 'materials' | 'suppliers', schema: z.ZodObject, permission: 'admin' | 'materials' | 'suppliers') {
  const write = async (userId: number, id: number | null, input: unknown) => {
    const current = id ? await one(pool, `SELECT * FROM ${table} WHERE id = $1`, [id]) : undefined;
    // A category's kind is fixed once created.
    const fixed = table === 'categories' && current ? { kind: current.kind } : {};
    const body = schema.parse({ ...(input as object), ...fixed }) as Record<string, unknown>;
    // Column names come from the schema above, never from the request.
    const cols = Object.keys(schema.shape);
    const vals = cols.map((c) => body[c]);
    return tx(async (db) => {
      if (table === 'materials') {
        const cat = await one(db, `SELECT 1 FROM categories WHERE id = $1 AND kind = 'material'`, [body.category_id]);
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
  mastersRouter.post(`/${table}`, allow(permission), async (req, res) => void res.status(201).json(await write(req.user.id, null, req.body)));
  mastersRouter.put(`/${table}/:id`, allow(permission), async (req, res) =>
    void res.json(await write(req.user.id, zId.parse(req.params.id), req.body)));
}
crud('categories', zCategory, 'admin');
crud('materials', zMaterial, 'materials');
crud('suppliers', zSupplier, 'suppliers');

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

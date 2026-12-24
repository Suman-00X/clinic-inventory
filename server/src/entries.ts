import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireCan, type Permission } from './auth.ts';
import { many, one, pool, tx, type Db } from './db.ts';
import { HttpError, ORDER_ERROR, audit, inOrder, once, round3, rupees, today, zDate, zId, zMoney, zPastDate, zQty, zText } from './lib.ts';
import { checkProof } from './proofs.ts';

export const entriesRouter = Router();
entriesRouter.use(requireAuth);

/** The two kinds people make; the others are only on entries from before this design. */
export const TYPES = ['purchase', 'use'] as const;
type EntryType = (typeof TYPES)[number] | 'opening' | 'count_in' | 'payment';
const PERMISSION: Record<EntryType, Permission> = { purchase: 'purchase', use: 'use', opening: 'admin', count_in: 'admin', payment: 'admin' };
/** How an entry's quantity moves its batch. */
const STOCK_SIGN: Record<EntryType, 1 | -1 | 0> = { purchase: 1, opening: 1, count_in: 1, use: -1, payment: 0 };
const CREATES_LOT = (t: EntryType) => t === 'opening' || t === 'purchase';

/* ------------------------------ create ------------------------------ */

const base = {
  requestId: z.uuid(),
  date: zPastDate,
  note: zText(500),
  proofId: z.uuid().nullish(),
};
const positiveMoney = zMoney.refine((n) => n > 0, 'Enter a price greater than 0');
const positiveQty = zQty.refine((n) => n > 0, 'Enter a quantity greater than 0');
const product = z.object({ materialId: zId, qty: positiveQty, amount: positiveMoney, batchNo: zText(60), expiry: zDate.nullish() });
/** A bill line that never enters the inventory, such as a repair. */
const other = z.object({ categoryId: zId, item: z.string().trim().min(1, 'Enter what this was for').max(120), amount: positiveMoney });
const line = z.any().transform((v, ctx) => {
  const r = (v?.materialId ? product : other).safeParse(v);
  if (r.success) return r.data as Partial<z.infer<typeof product>> & Partial<z.infer<typeof other>> & { amount: number };
  ctx.addIssue({ code: 'custom', message: r.error.issues[0].message.startsWith('Invalid') ? 'Choose a category and product for every item' : r.error.issues[0].message });
  return z.NEVER;
});

const zEntry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('purchase'), ...base, supplierId: zId.nullish(), reference: zText(60), lines: z.array(line).min(1).max(50) }),
  z.object({ type: z.literal('use'), ...base, materialId: zId, qty: positiveQty, reasonId: zId, lotId: zId.nullish(), party: zText(80) }),
]);
type NewEntry = z.infer<typeof zEntry>;

type Insert = {
  type: EntryType; date: string; amount: number; groupId: string; userId: number;
  categoryId: number; materialId?: number; supplierId?: number | null; lotId?: number; qty?: number; reasonId?: number;
  item?: string; party?: string | null; reference?: string | null; note?: string | null; proofId?: string | null;
};
async function insert(db: Db, e: Insert) {
  const counter = await one(db, `UPDATE counters SET value = value + 1 WHERE name = 'entry' RETURNING value`);
  const row = await one(
    db,
    `INSERT INTO entries (serial, group_id, type, entry_date, category_id, material_id, supplier_id, lot_id, qty, net_qty,
                          amount, net_amount, party, reference, reason_id, item, note, proof_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id, serial`,
    [counter!.value, e.groupId, e.type, e.date, e.categoryId, e.materialId ?? null, e.supplierId ?? null, e.lotId ?? null,
     e.qty ?? null, e.amount, e.party ?? null, e.reference ?? null, e.reasonId ?? null, e.item ?? null, e.note ?? null, e.proofId ?? null, e.userId],
  );
  return row as { id: number; serial: number };
}

const findMaterial = (db: Db, id: number) =>
  one(db, `SELECT m.*, c.proof_required, c.name AS category FROM materials m JOIN categories c ON c.id = m.category_id WHERE m.id = $1`, [id]);

/** Locks batches in id order, then reads them (a second query, so costs are current once the locks are held). */
async function lockLots(db: Db, where: 'id' | 'material_id', value: number) {
  await db.query(`SELECT id FROM lots WHERE ${where} = $1 ORDER BY id FOR UPDATE`, [value]);
  return many(
    db,
    `SELECT l.*, s.entry_date AS received, s.net_amount, s.net_qty, m.name AS material, m.unit, m.category_id
       FROM lots l JOIN entries s ON s.id = l.source_id JOIN materials m ON m.id = l.material_id
      WHERE l.${where} = $1 ORDER BY l.expiry NULLS LAST, s.entry_date, l.id`,
    [value],
  );
}
const costOf = (lot: Record<string, any>, qty: number) => (lot.net_qty > 0 ? Math.round((qty * lot.net_amount) / lot.net_qty) : 0);
const move = (db: Db, lotId: number, delta: number) =>
  db.query('UPDATE lots SET on_hand = on_hand + $2::numeric WHERE id = $1', [lotId, delta]);

async function create(db: Db, e: NewEntry, userId: number) {
  const proofId = await checkProof(db, e.proofId, userId);
  const common = { date: e.date, note: e.note, proofId, groupId: randomUUID(), userId };

  if (e.type === 'purchase') {
    const supplierId = e.supplierId ?? null;
    if (!supplierId && e.lines.some((l) => l.materialId)) throw new HttpError(400, 'Choose a supplier');
    if (supplierId && !(await one(db, 'SELECT 1 FROM suppliers WHERE id = $1 AND active', [supplierId]))) throw new HttpError(400, 'Choose a supplier');
    await db.query('INSERT INTO bills (id, bill_date, supplier_id, reference) VALUES ($1, $2, $3, $4)', [common.groupId, e.date, supplierId, e.reference]);
    const bill = { ...common, type: e.type, supplierId, reference: e.reference };
    const needsProof = (c: Record<string, any>, name: string) => {
      if (c.proof_required && !proofId) throw new HttpError(400, `A bill photo or PDF is required for ${name}`);
    };
    const out = [];
    for (const l of e.lines) {
      if (!l.materialId) {
        const cat = await one(db, 'SELECT * FROM categories WHERE id = $1 AND active', [l.categoryId]);
        if (!cat) throw new HttpError(400, 'Choose a category');
        if (cat.stocked) throw new HttpError(400, `Choose a product for ${cat.name}`);
        needsProof(cat, cat.name);
        out.push(await insert(db, { ...bill, categoryId: cat.id, item: l.item, amount: l.amount }));
        continue;
      }
      const m = await findMaterial(db, l.materialId);
      if (!m?.active) throw new HttpError(400, 'Choose a product from the list');
      needsProof(m, m.category);
      if (m.track_expiry && !l.expiry) throw new HttpError(400, `Enter the expiry date for ${m.name}`);
      const row = await insert(db, { ...bill, materialId: m.id, categoryId: m.category_id, qty: l.qty, amount: l.amount });
      const lot = await one(db, 'INSERT INTO lots (material_id, source_id, batch_no, expiry, on_hand) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
        m.id, row.id, l.batchNo, l.expiry ?? null, l.qty,
      ]);
      await db.query('UPDATE entries SET lot_id = $2 WHERE id = $1', [row.id, lot!.id]);
      out.push(row);
    }
    return out;
  }

  const reason = await one(db, 'SELECT * FROM use_reasons WHERE id = $1 AND active', [e.reasonId]);
  if (!reason) throw new HttpError(400, 'Choose what happened to it');
  const lots = await lockLots(db, 'material_id', e.materialId);
  const usable = lots.filter(
    (l) => l.on_hand > 0 && l.received <= e.date && (reason.allow_expired || !l.expiry || l.expiry >= e.date) && (!e.lotId || l.id === e.lotId),
  );
  const available = round3(usable.reduce((s, l) => s + l.on_hand, 0));
  if (available < e.qty)
    throw new HttpError(400, `Only ${available} ${lots[0]?.unit ?? ''} available on that date${reason.allow_expired ? '' : " (expired stock can't be used)"}`);
  // Earliest expiry first; one entry per batch. The cost is kept for checks but never shown or added to spending.
  const out = [];
  let left = e.qty;
  for (const lot of usable) {
    if (left <= 0) break;
    const qty = Math.min(left, lot.on_hand);
    out.push(await insert(db, {
      ...common, type: 'use', reasonId: reason.id, materialId: e.materialId, categoryId: lot.category_id, lotId: lot.id, qty, amount: costOf(lot, qty), party: e.party,
    }));
    await move(db, lot.id, -qty);
    left = round3(left - qty);
  }
  return out;
}

entriesRouter.post('/', async (req, res) => {
  const body = zEntry.parse(req.body);
  requireCan(req.user, body.type);
  const entries = await tx((db) =>
    once(db, body.requestId, req.user.id, async () => {
      const rows = await create(db, body, req.user.id);
      await audit(db, req.user.id, 'entry.create', { type: body.type, serials: rows.map((r) => r.serial) });
      return rows;
    }),
  );
  res.status(201).json({ entries });
});

/* ------------------------------ reversal ------------------------------ */
// The only change allowed after saving. Older entries may also have corrections (+), which stay readable.

const zAdjust = z.object({
  requestId: z.uuid(),
  qty: zQty.default(0),
  amount: zMoney.default(0),
  reason: z.string().trim().min(1, 'A reason is required').max(300),
  proofId: z.uuid().nullish(),
});

entriesRouter.post('/:id/adjustments', async (req, res) => {
  const id = zId.parse(req.params.id);
  const body = zAdjust.parse(req.body);
  const result = await tx((db) =>
    once(db, body.requestId, req.user.id, async () => {
      const entry = await one(db, 'SELECT * FROM entries WHERE id = $1 FOR UPDATE', [id]);
      if (!entry) throw new HttpError(404, 'Transaction not found');
      const type = entry.type as EntryType;
      requireCan(req.user, PERMISSION[type]);
      if (type === 'payment') throw new HttpError(400, 'Payments are now marked on the bill');
      const proofId = await checkProof(db, body.proofId, req.user.id);

      const qty = entry.qty === null ? 0 : body.qty;
      let amount = body.amount;
      if (entry.qty === null && body.qty) throw new HttpError(400, 'This entry has no quantity');
      if (qty > (entry.net_qty ?? 0)) throw new HttpError(400, `A reversal can't exceed the remaining quantity (${entry.net_qty})`);

      if (qty) {
        const [lot] = await lockLots(db, 'id', entry.lot_id);
        const delta = round3(-STOCK_SIGN[type] * qty);
        if (lot.on_hand + delta < 0)
          throw new HttpError(400, `Only ${lot.on_hand} ${lot.unit} of this batch is left in stock; the rest has been used`);
        // Stock used, wasted or counted is valued by the system, not typed in.
        if (!CREATES_LOT(type))
          amount = Math.round((entry.net_amount * qty) / entry.net_qty);
        await move(db, lot.id, delta);
      } else if (STOCK_SIGN[type] && !CREATES_LOT(type)) {
        throw new HttpError(400, 'Enter a quantity');
      }
      if (!qty && !amount) throw new HttpError(400, entry.qty === null ? 'Enter an amount' : 'Enter a quantity, an amount, or both');
      if (amount > entry.net_amount)
        throw new HttpError(400, `A reversal can't exceed the remaining amount (${rupees(entry.net_amount)})`);

      const updated = await one(
        db,
        `UPDATE entries SET net_qty = net_qty - $2::numeric, net_amount = net_amount - $3::bigint, adj_count = adj_count + 1
          WHERE id = $1 RETURNING serial, net_qty, net_amount, adj_count`,
        [id, qty, amount],
      );
      await db.query(
        `INSERT INTO adjustments (entry_id, seq, kind, adj_date, qty, amount, reason, proof_id, created_by)
         VALUES ($1, $2, 'reversal', $3, $4, $5, $6, $7, $8)`,
        [id, updated!.adj_count, today(), qty, amount, body.reason, proofId, req.user.id],
      );
      const label = `#${updated!.serial}.${updated!.adj_count}`;
      await audit(db, req.user.id, 'entry.reversal', { label, qty, amount, reason: body.reason });
      return { label, net_qty: updated!.net_qty, net_amount: updated!.net_amount };
    }),
  );
  res.status(201).json(result);
});

/* ------------------------------- read ------------------------------- */

const SELECT = `
  SELECT e.*, c.name AS category, m.name AS material, m.unit, s.name AS supplier, r.name AS reason, l.batch_no, l.expiry, u.name AS created_by_name
    FROM entries e
    LEFT JOIN categories c ON c.id = e.category_id LEFT JOIN materials m ON m.id = e.material_id
    LEFT JOIN suppliers s ON s.id = e.supplier_id LEFT JOIN lots l ON l.id = e.lot_id
    LEFT JOIN use_reasons r ON r.id = e.reason_id JOIN users u ON u.id = e.created_by`;

const zFilters = z.object({
  type: z.enum(TYPES).optional(),
  reason: zId.optional(),
  stocked: z.enum(['0', '1']).optional(),
  by: zId.optional(),
  category: zId.optional(),
  material: zId.optional(),
  supplier: zId.optional(),
  from: zDate.optional(),
  to: zDate.optional(),
  q: z.string().trim().max(60).optional(),
  cursor: z.string().regex(/^\d{4}-\d{2}-\d{2}_\d+$/).optional(),
}).refine(inOrder, ORDER_ERROR);

entriesRouter.get('/', async (req, res) => {
  const f = zFilters.parse(req.query);
  const where = [`e.type <> 'payment'`];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => where.push(sql.replaceAll('?', `$${params.push(v)}`));
  if (f.type) add('e.type = ?', f.type);
  if (f.reason) add('e.reason_id = ?', f.reason);
  if (f.stocked) add('(e.material_id IS NOT NULL) = ?', f.stocked === '1');
  if (f.by) add('e.created_by = ?', f.by);
  if (f.category) add('e.category_id = ?', f.category);
  if (f.material) add('e.material_id = ?', f.material);
  if (f.supplier) add('e.supplier_id = ?', f.supplier);
  if (f.from) add('e.entry_date >= ?', f.from);
  if (f.to) add('e.entry_date <= ?', f.to);
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
    add(`(m.name ILIKE ? OR e.item ILIKE ? OR s.name ILIKE ? OR e.party ILIKE ? OR e.note ILIKE ? OR e.reference ILIKE ? OR l.batch_no ILIKE ?
          OR '#' || e.serial ILIKE ?)`, like);
  }
  if (f.cursor) {
    const [d, s] = f.cursor.split('_');
    where.push(`(e.entry_date, e.serial) < ($${params.push(d)}::date, $${params.push(s)}::bigint)`);
  }
  const rows = await many(pool, `${SELECT} WHERE ${where.join(' AND ')} ORDER BY e.entry_date DESC, e.serial DESC LIMIT 41`, params);
  const items = rows.slice(0, 40);
  const last = items.at(-1);
  res.json({ items, nextCursor: rows.length > 40 && last ? `${last.entry_date}_${last.serial}` : null });
});

entriesRouter.get('/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const entry = await one(pool, `${SELECT} WHERE e.id = $1`, [id]);
  if (!entry) throw new HttpError(404, 'Transaction not found');
  const [adjustments, related, proofs, bill] = await Promise.all([
    many(pool, `SELECT a.*, u.name AS created_by_name FROM adjustments a JOIN users u ON u.id = a.created_by WHERE entry_id = $1 ORDER BY seq`, [id]),
    many(pool, `SELECT e.id, e.serial, coalesce(m.name, e.item) AS material, e.net_amount FROM entries e LEFT JOIN materials m ON m.id = e.material_id
                 WHERE e.group_id = $1 AND e.id <> $2 ORDER BY e.serial`, [entry.group_id, id]),
    many(pool, `SELECT id, mime FROM proofs WHERE id = $1 OR id IN (SELECT proof_id FROM adjustments WHERE entry_id = $2)`, [entry.proof_id, id]),
    one(pool, 'SELECT id, amount, due, paid_amount, paid_on FROM bill_totals WHERE id = $1', [entry.group_id]),
  ]);
  res.json({
    entry, adjustments, related, bill,
    proofTypes: Object.fromEntries(proofs.map((p) => [p.id, p.mime])),
    permission: PERMISSION[entry.type as EntryType],
    pricedByUser: STOCK_SIGN[entry.type as EntryType] === 0 || CREATES_LOT(entry.type),
  });
});

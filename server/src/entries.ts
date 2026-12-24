import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { can, requireAuth, requireCan, type Access } from './auth.ts';
import { many, one, pool, tx, type Db } from './db.ts';
import { HttpError, ORDER_ERROR, audit, facets, inOrder, like, once, orderBy, pageOf, round3, rupees, today, zChange, zDate, zDir, zId, zMoney, zPage, zPastDate, zQty, zText } from './lib.ts';
import { checkProof } from './proofs.ts';

export const entriesRouter = Router();
entriesRouter.use(requireAuth);

/** The two kinds people make; the others are only on entries from before this design. */
export const TYPES = ['purchase', 'use'] as const;
type EntryType = (typeof TYPES)[number] | 'opening' | 'count_in' | 'payment';
const PERMISSION: Record<EntryType, Access> = { purchase: 'purchase', use: 'use', opening: 'admin', count_in: 'admin', payment: 'admin' };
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
/** The quantity is left out for what never enters the inventory, such as an electricity bill. */
const line = z.object({ materialId: z.preprocess((v) => Number(v) || 0, z.number().int().positive('Choose a category and product for every item')), qty: positiveQty.nullish(), amount: positiveMoney, expiry: zDate.nullish() });

const zEntry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('purchase'), ...base, supplierId: zId.nullish(), lines: z.array(line).min(1).max(50) }),
  z.object({ type: z.literal('use'), ...base, materialId: zId, qty: positiveQty, reasonId: zId }),
]);
type NewEntry = z.infer<typeof zEntry>;

type Insert = {
  type: EntryType; date: string; amount: number; groupId: string; userId: number;
  materialId: number; supplierId?: number | null; lotId?: number; qty?: number; reasonId?: number;
  note?: string | null; proofId?: string | null;
};
async function insert(db: Db, e: Insert) {
  const counter = await one(db, `UPDATE counters SET value = value + 1 WHERE name = 'entry' RETURNING value`);
  const row = await one(
    db,
    `INSERT INTO entries (serial, group_id, type, entry_date, material_id, supplier_id, lot_id, qty, net_qty,
                          amount, net_amount, reason_id, note, proof_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $9, $10, $11, $12, $13) RETURNING id, serial`,
    [counter!.value, e.groupId, e.type, e.date, e.materialId, e.supplierId ?? null, e.lotId ?? null,
     e.qty ?? null, e.amount, e.reasonId ?? null, e.note ?? null, e.proofId ?? null, e.userId],
  );
  return row as { id: number; serial: number };
}

const findMaterial = (db: Db, id: number) =>
  one(db, `SELECT m.*, c.stocked FROM materials m JOIN categories c ON c.id = m.category_id WHERE m.id = $1`, [id]);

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
    if (supplierId && !(await one(db, 'SELECT 1 FROM suppliers WHERE id = $1 AND active', [supplierId]))) throw new HttpError(400, 'Choose a supplier');
    await db.query('INSERT INTO bills (id, bill_date, supplier_id) VALUES ($1, $2, $3)', [common.groupId, e.date, supplierId]);
    const bill = { ...common, type: e.type, supplierId };
    const out = [];
    for (const l of e.lines) {
      const m = await findMaterial(db, l.materialId);
      if (!m?.active) throw new HttpError(400, 'Choose a product from the list');
      if (!m.stocked) {
        out.push(await insert(db, { ...bill, materialId: m.id, amount: l.amount }));
        continue;
      }
      if (!supplierId) throw new HttpError(400, 'Choose a supplier');
      if (!l.qty) throw new HttpError(400, `Enter the quantity of ${m.name}`);
      if (m.track_expiry && !l.expiry) throw new HttpError(400, `Enter the expiry date for ${m.name}`);
      const row = await insert(db, { ...bill, materialId: m.id, qty: l.qty, amount: l.amount });
      const lot = await one(db, 'INSERT INTO lots (material_id, source_id, expiry, on_hand) VALUES ($1, $2, $3, $4) RETURNING id', [
        m.id, row.id, l.expiry ?? null, l.qty,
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
    (l) => l.on_hand > 0 && l.received <= e.date && (reason.allow_expired || !l.expiry || l.expiry >= e.date),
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
      ...common, type: 'use', reasonId: reason.id, materialId: e.materialId, lotId: lot.id, qty, amount: costOf(lot, qty),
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

/* ----------------------------- correction ----------------------------- */
// A sub-entry is the only change allowed after saving. It holds the difference: "-5" takes away, "5" adds.

const zAdjust = z.object({
  requestId: z.uuid(),
  qty: zChange(zQty),
  amount: zChange(zMoney),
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
      if (entry.created_by !== req.user.id && !can(req.user, 'admin')) throw new HttpError(403, 'Only the person who added this transaction, or an admin, can correct it');
      const proofId = await checkProof(db, body.proofId, req.user.id);

      const qty = entry.qty === null ? 0 : body.qty;
      let amount = body.amount;
      if (entry.qty === null && body.qty) throw new HttpError(400, 'This entry has no quantity');
      if (round3((entry.net_qty ?? 0) + qty) < 0) throw new HttpError(400, `This entry has only ${entry.net_qty} left to take away`);

      if (qty) {
        const [lot] = await lockLots(db, 'id', entry.lot_id);
        const delta = round3(STOCK_SIGN[type] * qty);
        if (round3(lot.on_hand + delta) < 0)
          throw new HttpError(400, `Only ${lot.on_hand} ${lot.unit} of this purchase is left in stock; the rest has been used`);
        // Stock used, wasted or counted is valued by the system, not typed in.
        if (!CREATES_LOT(type)) amount = qty < 0 ? Math.round((entry.net_amount * qty) / entry.net_qty) : costOf(lot, qty);
        await move(db, lot.id, delta);
      } else if (STOCK_SIGN[type] && !CREATES_LOT(type)) {
        throw new HttpError(400, 'Enter a quantity');
      }
      if (!qty && !amount) throw new HttpError(400, 'Nothing has changed');
      if (entry.net_amount + amount < 0) throw new HttpError(400, `This entry has only ${rupees(entry.net_amount)} left to take away`);

      const updated = await one(
        db,
        `UPDATE entries SET net_qty = net_qty + $2::numeric, net_amount = net_amount + $3::bigint, adj_count = adj_count + 1
          WHERE id = $1 RETURNING serial, net_qty, net_amount, adj_count`,
        [id, qty, amount],
      );
      await db.query(
        `INSERT INTO adjustments (entry_id, seq, adj_date, qty, amount, reason, proof_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, updated!.adj_count, today(), qty, amount, body.reason, proofId, req.user.id],
      );
      const label = `#${updated!.serial}.${updated!.adj_count}`;
      await audit(db, req.user.id, 'entry.correction', { label, ...(qty && { qty }), ...(type !== 'use' && amount && { rupees: amount / 100 }), reason: body.reason });
      return { label, net_qty: updated!.net_qty, net_amount: updated!.net_amount, adj_count: updated!.adj_count };
    }),
  );
  res.status(201).json(result);
});

/* ------------------------------- read ------------------------------- */

const SELECT = `
  SELECT e.*, m.category_id, c.name AS category, m.name AS material, m.unit, s.name AS supplier, r.name AS reason, l.expiry, u.name AS created_by_name
    FROM entries e
    LEFT JOIN materials m ON m.id = e.material_id LEFT JOIN categories c ON c.id = m.category_id
    LEFT JOIN suppliers s ON s.id = e.supplier_id LEFT JOIN lots l ON l.id = e.lot_id
    LEFT JOIN use_reasons r ON r.id = e.reason_id JOIN users u ON u.id = e.created_by`;

/** What each column sorts by. Products bought come before other expenses, then the take-out reasons by name. */
const SORT = {
  serial: ['e.serial'], product: ['lower(m.name)'], type: ["(e.type = 'use')", '(e.qty IS NULL)', 'r.name', 'e.type'], by: ['lower(u.name)'],
  qty: ["CASE WHEN e.type = 'use' THEN -e.net_qty ELSE e.net_qty END"], price: ["CASE WHEN e.type <> 'use' THEN e.net_amount END"],
};

const zFilters = z.object({
  type: z.enum(TYPES).optional(),
  reason: zId.optional(),
  stocked: z.enum(['0', '1']).optional(),
  by: zId.optional(),
  adjusted: z.literal('1').optional(),
  proof: z.enum(['0', '1']).optional(),
  category: zId.optional(),
  material: zId.optional(),
  supplier: zId.optional(),
  from: zDate.optional(),
  to: zDate.optional(),
  q: z.string().trim().max(60).optional(),
  page: zPage,
  sort: z.enum(['serial', 'date', 'product', 'type', 'by', 'qty', 'price']).default('date'),
  dir: zDir,
}).refine(inOrder, ORDER_ERROR);

entriesRouter.get('/', async (req, res) => {
  const f = zFilters.parse(req.query);
  const where = [`e.type <> 'payment'`];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => where.push(sql.replaceAll('?', `$${params.push(v)}`));
  if (f.from) add('e.entry_date >= ?', f.from);
  if (f.to) add('e.entry_date <= ?', f.to);
  if (f.q) {
    add(`(m.name ILIKE ? OR s.name ILIKE ? OR e.note ILIKE ?
          OR '#' || e.serial ILIKE ?)`, like(f.q));
  }
  // The dropdowns are worked out from everything in these dates and this search.
  const choices = many(
    pool,
    `SELECT DISTINCT e.type, e.qty IS NOT NULL AS stocked, e.reason_id, m.category_id, e.material_id, e.supplier_id, e.created_by, e.adj_count > 0 AS adjusted, e.proof_id IS NOT NULL AS proof
       FROM entries e LEFT JOIN materials m ON m.id = e.material_id LEFT JOIN suppliers s ON s.id = e.supplier_id WHERE ${where.join(' AND ')}`,
    [...params],
  );
  if (f.type) add('e.type = ?', f.type);
  if (f.reason) add('e.reason_id = ?', f.reason);
  if (f.stocked) add('(e.qty IS NOT NULL) = ?', f.stocked === '1');
  if (f.adjusted) where.push('e.adj_count > 0');
  if (f.proof) add('(e.proof_id IS NOT NULL) = ?', f.proof === '1');
  if (f.by) add('e.created_by = ?', f.by);
  if (f.category) add('m.category_id = ?', f.category);
  if (f.material) add('e.material_id = ?', f.material);
  if (f.supplier) add('e.supplier_id = ?', f.supplier);
  // Newest first is written out so that it matches the index.
  const order = f.sort === 'date' ? `ORDER BY e.entry_date ${f.dir}, e.serial ${f.dir}` : orderBy(SORT[f.sort], f.dir, ['e.entry_date', 'e.serial']);
  const [items, count, combos] = await Promise.all([
    many(pool, `${SELECT} WHERE ${where.join(' AND ')} ${order} ${pageOf(f.page)}`, params),
    one(pool, `SELECT count(*) AS total FROM entries e LEFT JOIN materials m ON m.id = e.material_id LEFT JOIN suppliers s ON s.id = e.supplier_id WHERE ${where.join(' AND ')}`, params),
    choices,
  ]);
  res.json({
    items, total: count!.total,
    // "kind" is the one dropdown for type, stocked and reason: s1 = products bought, s0 = other expenses, r3 = taken out for reason 3.
    facets: facets(combos, {
      kind: (r) => (r.type === 'use' ? ['use', `r${r.reason_id}`] : r.type === 'purchase' ? ['purchase', r.stocked ? 's1' : 's0'] : []),
      category: (r) => [r.category_id], material: (r) => [r.material_id], supplier: (r) => [r.supplier_id], by: (r) => [r.created_by],
      adjusted: (r) => (r.adjusted ? [1] : []), proof: (r) => [r.proof ? 1 : 0],
    }, { ...f, kind: f.reason ? `r${f.reason}` : f.stocked ? `s${f.stocked}` : f.type }),
  });
});

entriesRouter.get('/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const entry = await one(pool, `${SELECT} WHERE e.id = $1`, [id]);
  if (!entry) throw new HttpError(404, 'Transaction not found');
  const [adjustments, related, proofs, bill] = await Promise.all([
    many(pool, `SELECT a.*, u.name AS created_by_name FROM adjustments a JOIN users u ON u.id = a.created_by WHERE entry_id = $1 ORDER BY seq`, [id]),
    many(pool, `SELECT e.id, e.serial, m.name AS material, e.net_amount FROM entries e LEFT JOIN materials m ON m.id = e.material_id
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

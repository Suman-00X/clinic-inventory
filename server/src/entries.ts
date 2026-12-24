import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireCan, type Permission } from './auth.ts';
import { many, one, pool, tx, type Db } from './db.ts';
import { HttpError, ORDER_ERROR, audit, inOrder, once, round3, rupees, today, zDate, zId, zMoney, zPastDate, zQty, zText } from './lib.ts';
import { checkProof } from './proofs.ts';

export const entriesRouter = Router();
entriesRouter.use(requireAuth);

export const TYPES = ['opening', 'purchase', 'issue', 'wastage', 'count_in', 'count_out', 'expense', 'payment'] as const;
type EntryType = (typeof TYPES)[number];
const PERMISSION: Record<EntryType, Permission> = {
  opening: 'opening', purchase: 'purchase', issue: 'issue', wastage: 'wastage',
  count_in: 'count', count_out: 'count', expense: 'expense', payment: 'payment',
};
/** How an entry's quantity moves its batch. */
const STOCK_SIGN: Record<EntryType, 1 | -1 | 0> = {
  opening: 1, purchase: 1, count_in: 1, issue: -1, wastage: -1, count_out: -1, expense: 0, payment: 0,
};
const CREATES_LOT = (t: EntryType) => t === 'opening' || t === 'purchase';

/* ------------------------------ create ------------------------------ */

const base = {
  requestId: z.uuid(),
  date: zPastDate,
  note: zText(500),
  proofId: z.uuid().nullish(),
};
const mode = z.enum(['cash', 'upi', 'bank', 'card', 'cheque'], 'Choose a payment mode');
const positiveMoney = zMoney.refine((n) => n > 0, 'Enter an amount greater than 0');
const positiveQty = zQty.refine((n) => n > 0, 'Enter a quantity greater than 0');
const line = z.object({
  materialId: zId,
  qty: positiveQty,
  amount: zMoney,
  batchNo: zText(60),
  expiry: zDate.nullish(),
});

const zEntry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('purchase'), ...base, supplierId: zId, reference: zText(60), lines: z.array(line).min(1).max(50) }),
  z.object({ type: z.literal('opening'), ...base, lines: z.array(line).min(1).max(50) }),
  z.object({ type: z.literal('issue'), ...base, materialId: zId, qty: positiveQty, lotId: zId.nullish(), party: z.string().trim().min(1, 'Enter who it was issued to').max(80) }),
  z.object({ type: z.literal('wastage'), ...base, note: z.string().trim().min(1, 'A reason is required').max(500), lotId: zId, qty: positiveQty }),
  z.object({ type: z.literal('count'), ...base, note: z.string().trim().min(1, 'A reason is required').max(500), lotId: zId, counted: zQty }),
  z.object({ type: z.literal('expense'), ...base, categoryId: zId, amount: positiveMoney, party: zText(80), reference: zText(60), paymentMode: mode }),
  z.object({ type: z.literal('payment'), ...base, supplierId: zId, amount: positiveMoney, reference: zText(60), paymentMode: mode }),
]);
type NewEntry = z.infer<typeof zEntry>;

type Insert = {
  type: EntryType; date: string; amount: number; groupId: string; userId: number;
  categoryId?: number | null; materialId?: number; supplierId?: number; lotId?: number; qty?: number;
  party?: string | null; reference?: string | null; paymentMode?: string; note?: string | null; proofId?: string | null;
};
async function insert(db: Db, e: Insert) {
  const counter = await one(db, `UPDATE counters SET value = value + 1 WHERE name = 'entry' RETURNING value`);
  const row = await one(
    db,
    `INSERT INTO entries (serial, group_id, type, entry_date, category_id, material_id, supplier_id, lot_id, qty, net_qty,
                          amount, net_amount, party, reference, payment_mode, note, proof_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $10, $11, $12, $13, $14, $15, $16) RETURNING id, serial`,
    [counter!.value, e.groupId, e.type, e.date, e.categoryId ?? null, e.materialId ?? null, e.supplierId ?? null, e.lotId ?? null,
     e.qty ?? null, e.amount, e.party ?? null, e.reference ?? null, e.paymentMode ?? null, e.note ?? null, e.proofId ?? null, e.userId],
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

  switch (e.type) {
    case 'purchase':
    case 'opening': {
      const supplier = e.type === 'purchase' ? { supplierId: e.supplierId, reference: e.reference } : {};
      if (e.type === 'purchase' && !(await one(db, 'SELECT 1 FROM suppliers WHERE id = $1 AND active', [e.supplierId])))
        throw new HttpError(400, 'Choose a supplier');
      const out = [];
      for (const l of e.lines) {
        const m = await findMaterial(db, l.materialId);
        if (!m?.active) throw new HttpError(400, 'Choose a material from the list');
        if (e.type === 'purchase' && m.proof_required && !proofId) throw new HttpError(400, `A bill photo or PDF is required for ${m.category}`);
        if (m.track_expiry && !l.expiry) throw new HttpError(400, `Enter the expiry date for ${m.name}`);
        const row = await insert(db, {
          ...common, ...supplier, type: e.type, materialId: m.id, categoryId: m.category_id, qty: l.qty, amount: l.amount,
        });
        const lot = await one(db, 'INSERT INTO lots (material_id, source_id, batch_no, expiry, on_hand) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
          m.id, row.id, l.batchNo, l.expiry ?? null, l.qty,
        ]);
        await db.query('UPDATE entries SET lot_id = $2 WHERE id = $1', [row.id, lot!.id]);
        out.push(row);
      }
      return out;
    }

    case 'issue': {
      const lots = await lockLots(db, 'material_id', e.materialId);
      const usable = lots.filter(
        (l) => l.on_hand > 0 && l.received <= e.date && (!l.expiry || l.expiry >= e.date) && (!e.lotId || l.id === e.lotId),
      );
      const available = round3(usable.reduce((s, l) => s + l.on_hand, 0));
      if (available < e.qty) {
        const unit = lots[0]?.unit ?? '';
        throw new HttpError(400, `Only ${available} ${unit} available to issue on that date (expired stock can't be issued)`);
      }
      // Earliest expiry first; one entry per batch used.
      const out = [];
      let left = e.qty;
      for (const lot of usable) {
        if (left <= 0) break;
        const qty = Math.min(left, lot.on_hand);
        out.push(await insert(db, {
          ...common, type: 'issue', materialId: e.materialId, categoryId: lot.category_id, lotId: lot.id, qty, amount: costOf(lot, qty), party: e.party,
        }));
        await move(db, lot.id, -qty);
        left = round3(left - qty);
      }
      return out;
    }

    case 'wastage':
    case 'count': {
      const [lot] = await lockLots(db, 'id', e.lotId);
      if (!lot) throw new HttpError(400, 'Choose a batch');
      if (e.date < lot.received) throw new HttpError(400, `This batch was only received on ${lot.received}`);
      const delta = e.type === 'wastage' ? -e.qty : round3(e.counted - lot.on_hand);
      if (delta === 0) throw new HttpError(400, 'The count matches the stock, so there is nothing to record');
      if (lot.on_hand + delta < 0) throw new HttpError(400, `Only ${lot.on_hand} ${lot.unit} left in this batch`);
      const qty = Math.abs(delta);
      const row = await insert(db, {
        ...common, type: e.type === 'wastage' ? 'wastage' : delta > 0 ? 'count_in' : 'count_out',
        materialId: lot.material_id, categoryId: lot.category_id, lotId: lot.id, qty, amount: costOf(lot, qty),
      });
      await move(db, lot.id, delta);
      return [row];
    }

    case 'expense': {
      const cat = await one(db, `SELECT * FROM categories WHERE id = $1 AND kind = 'expense' AND active`, [e.categoryId]);
      if (!cat) throw new HttpError(400, 'Choose a category');
      if (cat.proof_required && !proofId) throw new HttpError(400, `A proof is required for ${cat.name}`);
      if (cat.name === 'Others' && !e.note) throw new HttpError(400, 'Add a note describing what "Others" is');
      return [await insert(db, { ...common, type: 'expense', categoryId: cat.id, amount: e.amount, party: e.party, reference: e.reference, paymentMode: e.paymentMode })];
    }

    case 'payment': {
      if (!(await one(db, 'SELECT 1 FROM suppliers WHERE id = $1', [e.supplierId]))) throw new HttpError(400, 'Choose a supplier');
      return [await insert(db, { ...common, type: 'payment', supplierId: e.supplierId, amount: e.amount, reference: e.reference, paymentMode: e.paymentMode })];
    }
  }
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

/* ----------------------- reversal / correction ----------------------- */

const zAdjust = z.object({
  requestId: z.uuid(),
  kind: z.enum(['reversal', 'correction']),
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
      if (!entry) throw new HttpError(404, 'Entry not found');
      const type = entry.type as EntryType;
      requireCan(req.user, PERMISSION[type]);
      const proofId = await checkProof(db, body.proofId, req.user.id);

      const sign = body.kind === 'reversal' ? -1 : 1;
      const qty = entry.qty === null ? 0 : body.qty;
      let amount = body.amount;
      if (entry.qty === null && body.qty) throw new HttpError(400, 'This entry has no quantity');
      if (sign < 0 && qty > (entry.net_qty ?? 0)) throw new HttpError(400, `A reversal can't exceed the remaining quantity (${entry.net_qty})`);

      if (qty) {
        const [lot] = await lockLots(db, 'id', entry.lot_id);
        const delta = round3(sign * STOCK_SIGN[type] * qty);
        if (lot.on_hand + delta < 0)
          throw new HttpError(400, `Only ${lot.on_hand} ${lot.unit} of this batch is left in stock; the rest has been used`);
        // Stock used, wasted or counted is valued by the system, not typed in.
        if (!CREATES_LOT(type))
          amount = sign < 0 ? Math.round((entry.net_amount * qty) / entry.net_qty) : costOf(lot, qty);
        await move(db, lot.id, delta);
      } else if (STOCK_SIGN[type] && !CREATES_LOT(type)) {
        throw new HttpError(400, 'Enter a quantity');
      }
      if (!qty && !amount) throw new HttpError(400, entry.qty === null ? 'Enter an amount' : 'Enter a quantity, an amount, or both');
      if (sign < 0 && amount > entry.net_amount)
        throw new HttpError(400, `A reversal can't exceed the remaining amount (${rupees(entry.net_amount)})`);

      const updated = await one(
        db,
        `UPDATE entries SET net_qty = net_qty + $2::numeric, net_amount = net_amount + $3::bigint, adj_count = adj_count + 1
          WHERE id = $1 RETURNING serial, net_qty, net_amount, adj_count`,
        [id, sign * qty, sign * amount],
      );
      await db.query(
        `INSERT INTO adjustments (entry_id, seq, kind, adj_date, qty, amount, reason, proof_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, updated!.adj_count, body.kind, today(), qty, amount, body.reason, proofId, req.user.id],
      );
      const label = `#${updated!.serial}.${updated!.adj_count}`;
      await audit(db, req.user.id, `entry.${body.kind}`, { label, qty, amount, reason: body.reason });
      return { label, net_qty: updated!.net_qty, net_amount: updated!.net_amount };
    }),
  );
  res.status(201).json(result);
});

/* ------------------------------- read ------------------------------- */

const SELECT = `
  SELECT e.*, c.name AS category, m.name AS material, m.unit, s.name AS supplier, l.batch_no, l.expiry, u.name AS created_by_name
    FROM entries e
    LEFT JOIN categories c ON c.id = e.category_id LEFT JOIN materials m ON m.id = e.material_id
    LEFT JOIN suppliers s ON s.id = e.supplier_id LEFT JOIN lots l ON l.id = e.lot_id
    JOIN users u ON u.id = e.created_by`;

const zFilters = z.object({
  type: z.enum(TYPES).optional(),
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
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => where.push(sql.replaceAll('?', `$${params.push(v)}`));
  if (f.type) add('e.type = ?', f.type);
  if (f.category) add('e.category_id = ?', f.category);
  if (f.material) add('e.material_id = ?', f.material);
  if (f.supplier) add('e.supplier_id = ?', f.supplier);
  if (f.from) add('e.entry_date >= ?', f.from);
  if (f.to) add('e.entry_date <= ?', f.to);
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
    add(`(m.name ILIKE ? OR s.name ILIKE ? OR e.party ILIKE ? OR e.note ILIKE ? OR e.reference ILIKE ? OR l.batch_no ILIKE ?
          OR '#' || e.serial ILIKE ?)`, like);
  }
  if (f.cursor) {
    const [d, s] = f.cursor.split('_');
    where.push(`(e.entry_date, e.serial) < ($${params.push(d)}::date, $${params.push(s)}::bigint)`);
  }
  const rows = await many(pool, `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.entry_date DESC, e.serial DESC LIMIT 41`, params);
  const items = rows.slice(0, 40);
  const last = items.at(-1);
  res.json({ items, nextCursor: rows.length > 40 && last ? `${last.entry_date}_${last.serial}` : null });
});

entriesRouter.get('/:id', async (req, res) => {
  const id = zId.parse(req.params.id);
  const entry = await one(pool, `${SELECT} WHERE e.id = $1`, [id]);
  if (!entry) throw new HttpError(404, 'Entry not found');
  const [adjustments, related, proofs] = await Promise.all([
    many(pool, `SELECT a.*, u.name AS created_by_name FROM adjustments a JOIN users u ON u.id = a.created_by WHERE entry_id = $1 ORDER BY seq`, [id]),
    many(pool, `SELECT e.id, e.serial, m.name AS material, e.net_amount FROM entries e LEFT JOIN materials m ON m.id = e.material_id
                 WHERE e.group_id = $1 AND e.id <> $2 ORDER BY e.serial`, [entry.group_id, id]),
    many(pool, `SELECT id, mime FROM proofs WHERE id = $1 OR id IN (SELECT proof_id FROM adjustments WHERE entry_id = $2)`, [entry.proof_id, id]),
  ]);
  res.json({
    entry, adjustments, related,
    proofTypes: Object.fromEntries(proofs.map((p) => [p.id, p.mime])),
    permission: PERMISSION[entry.type as EntryType],
    pricedByUser: STOCK_SIGN[entry.type as EntryType] === 0 || CREATES_LOT(entry.type),
  });
});

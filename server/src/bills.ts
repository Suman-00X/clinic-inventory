import { Router } from 'express';
import { z } from 'zod';
import { allow, requireAuth } from './auth.ts';
import { many, one, pool, tx, type Db } from './db.ts';
import { HttpError, ORDER_ERROR, audit, facets, inOrder, orderBy, pageOf, today, zDate, zDir, zId, zPage, zPastDate, zText } from './lib.ts';
import { checkProof } from './proofs.ts';

export const billsRouter = Router();
billsRouter.use(requireAuth);

const MODES = ['cash', 'upi', 'bank', 'card', 'cheque'] as const;
const zFilters = z
  .object({
    status: z.enum(['unpaid', 'paid']).optional(),
    supplier: zId.optional(),
    by: zId.optional(),
    category: zId.optional(),
    from: zDate.optional(),
    to: zDate.optional(),
    page: zPage,
    sort: z.enum(['serial', 'date', 'by', 'amount', 'status']).default('date'),
    dir: zDir,
  })
  .refine(inOrder, ORDER_ERROR);

const SORT = { serial: ['b.serial'], date: ['b.bill_date'], by: ['lower(o.name)'], amount: ['b.amount'], status: ['(b.due > 0)', 'b.paid_on'] };
const SELECT = `
  SELECT b.*, s.name AS supplier, o.name AS by, u.name AS paid_by_name,
         (SELECT json_agg(json_build_object('id', e.id, 'name', m.name, 'category', c.name, 'qty', e.net_qty, 'unit', m.unit) ORDER BY e.serial)
            FROM entries e JOIN materials m ON m.id = e.material_id JOIN categories c ON c.id = m.category_id WHERE e.bill_id = b.id) AS lines
    FROM bill_totals b LEFT JOIN suppliers s ON s.id = b.supplier_id JOIN users o ON o.id = b.created_by LEFT JOIN users u ON u.id = b.paid_by`;

billsRouter.get('/', async (req, res) => {
  const f = zFilters.parse(req.query);
  // Paid bills are looked up by the day they were paid.
  const params = [f.supplier ?? null, f.from ?? null, f.to ?? null, f.by ?? null, f.category ?? null, f.status ?? null];
  const where = (dated: string) => `($1::bigint IS NULL OR b.supplier_id = $1) AND ($2::date IS NULL OR ${dated} >= $2) AND ($3::date IS NULL OR ${dated} <= $3) AND ($4::bigint IS NULL OR b.created_by = $4)
    AND ($5::bigint IS NULL OR EXISTS (SELECT 1 FROM entries x JOIN materials m ON m.id = x.material_id WHERE x.bill_id = b.id AND m.category_id = $5))`;
  const dated = f.status === 'paid' ? 'b.paid_on' : 'b.bill_date';
  const listed = `WHERE ${where(dated)} AND ($6::text IS NULL OR ($6 = 'unpaid') = (b.due > 0))`;
  const [items, count, totals, people, combos] = await Promise.all([
    many(pool, `${SELECT} ${listed} ${orderBy(SORT[f.sort], f.dir, ['b.bill_date', 'b.serial'])} ${pageOf(f.page)}`, params),
    one(pool, `SELECT count(*) AS total FROM bill_totals b ${listed}`, params),
    one(pool, `SELECT coalesce(sum(b.due), 0) AS due, count(*) FILTER (WHERE b.due > 0) AS unpaid FROM bill_totals b WHERE ${where('b.bill_date')}`, params.slice(0, 5)),
    // Whoever added a bill has already paid the shop, so that person is owed. Listed for everyone, whichever person is chosen.
    many(
      pool,
      `SELECT u.id, u.name, sum(b.due) AS due, count(*) AS bills, max(b.bill_date) AS latest FROM bill_totals b JOIN users u ON u.id = b.created_by
        WHERE b.due > 0 AND ${where('b.bill_date')} GROUP BY u.id ORDER BY due DESC, u.name`,
      [...params.slice(0, 3), null, params[4]],
    ),
    many(
      pool,
      `SELECT DISTINCT b.supplier_id, b.created_by, b.due > 0 AS unpaid, ARRAY(SELECT DISTINCT m.category_id FROM entries x JOIN materials m ON m.id = x.material_id WHERE x.bill_id = b.id ORDER BY 1) AS categories
         FROM bill_totals b WHERE ($1::date IS NULL OR ${dated} >= $1) AND ($2::date IS NULL OR ${dated} <= $2)`,
      [f.from ?? null, f.to ?? null],
    ),
  ]);
  res.json({
    today: today(), items, total: count!.total, totals, people,
    facets: facets(combos, {
      status: (r) => [r.unpaid ? 'unpaid' : 'paid'], supplier: (r) => [r.supplier_id], by: (r) => [r.created_by], category: (r) => r.categories,
    }, f),
  });
});

const zPaid = z.object({
  paidOn: zPastDate,
  mode: z.enum(MODES).nullish().or(z.literal('').transform(() => null)),
  note: zText(300),
  proofId: z.uuid().nullish(),
});

/** Marks bills as paid back to the person who added them. Proof is optional; one proof can cover several bills. */
async function payBack(db: Db, bills: Record<string, any>[], body: z.infer<typeof zPaid>, adminId: number) {
  const latest = bills.map((b) => b.bill_date as string).sort().at(-1)!;
  if (body.paidOn < latest) throw new HttpError(400, `The ${bills.length > 1 ? 'latest bill' : 'bill'} is dated ${latest}, so it can't be paid before that`);
  const proofId = await checkProof(db, body.proofId, adminId);
  for (const b of bills) {
    // Paying the rest of a part-paid bill keeps the earlier proof unless there is a new one.
    await db.query('UPDATE bills SET paid_amount = $2, paid_on = $3, paid_mode = $4, paid_note = $5, paid_proof_id = $6, paid_by = $7 WHERE id = $1', [
      b.id, b.amount, body.paidOn, body.mode ?? null, body.note, proofId ?? b.paid_proof_id, adminId,
    ]);
    await audit(db, adminId, 'bill.paid', { bill: `#${b.serial}`, paidTo: b.by, rupees: b.due / 100, paidOn: body.paidOn, proof: Boolean(proofId ?? b.paid_proof_id) });
  }
}

const OWED = 'SELECT b.*, u.name AS by FROM bill_totals b JOIN users u ON u.id = b.created_by';

/** Pays one person back for all their unpaid bills. `total` is what the admin saw, so a bill added meanwhile is never included unseen. */
billsRouter.post('/pay-back', allow('admin'), async (req, res) => {
  const body = zPaid.extend({ userId: zId, total: z.number().int().positive() }).parse(req.body);
  const paid = await tx(async (db) => {
    await db.query("SELECT 1 FROM bills WHERE id IN (SELECT bill_id FROM entries WHERE created_by = $1 AND type = 'purchase') ORDER BY id FOR UPDATE", [body.userId]);
    const bills = await many(db, `${OWED} WHERE b.due > 0 AND b.created_by = $1 ORDER BY b.serial`, [body.userId]);
    const total = bills.reduce((n, b) => n + b.due, 0);
    if (total !== body.total) throw new HttpError(409, 'The amount has changed since you opened this. Close it and check the new total.');
    await payBack(db, bills, body, req.user.id);
    return bills.length;
  });
  res.json({ paid });
});

billsRouter.post('/:id/paid', allow('admin'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = zPaid.parse(req.body);
  await tx(async (db) => {
    await db.query('SELECT 1 FROM bills WHERE id = $1 FOR UPDATE', [id]);
    const bill = await one(db, `${OWED} WHERE b.id = $1`, [id]);
    if (!bill) throw new HttpError(404, 'Bill not found');
    if (bill.due <= 0) throw new HttpError(409, 'This bill has nothing left to pay');
    await payBack(db, [bill], body, req.user.id);
  });
  res.json({ ok: true });
});

/** Takes back a paid mark made by mistake; what it said stays in the audit log. */
billsRouter.delete('/:id/paid', allow('admin'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await tx(async (db) => {
    const old = await one(db, 'SELECT * FROM bills WHERE id = $1 FOR UPDATE', [id]);
    if (!old) throw new HttpError(404, 'Bill not found');
    if (!old.paid_on) throw new HttpError(409, 'This bill is not marked as paid');
    await db.query('UPDATE bills SET paid_amount = 0, paid_on = NULL, paid_mode = NULL, paid_note = NULL, paid_proof_id = NULL, paid_by = NULL WHERE id = $1', [id]);
    await audit(db, req.user.id, 'bill.unpaid', { billId: id, wasPaidOn: old.paid_on, rupees: old.paid_amount / 100, proofId: old.paid_proof_id });
  });
  res.json({ ok: true });
});

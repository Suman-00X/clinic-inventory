import { Router } from 'express';
import { z } from 'zod';
import { allow, requireAuth } from './auth.ts';
import { many, one, pool, tx } from './db.ts';
import { HttpError, ORDER_ERROR, audit, inOrder, today, zDate, zId, zPastDate, zText } from './lib.ts';
import { checkProof } from './proofs.ts';

export const billsRouter = Router();
billsRouter.use(requireAuth);

const MODES = ['cash', 'upi', 'bank', 'card', 'cheque'] as const;
const zFilters = z
  .object({
    status: z.enum(['unpaid', 'paid']).optional(),
    supplier: zId.optional(),
    by: zId.optional(),
    from: zDate.optional(),
    to: zDate.optional(),
    cursor: z.string().regex(/^\d{4}-\d{2}-\d{2}_\d+$/).optional(),
  })
  .refine(inOrder, ORDER_ERROR);

const SELECT = `
  SELECT b.*, s.name AS supplier, u.name AS paid_by_name,
         (SELECT json_agg(json_build_object('id', e.id, 'name', coalesce(m.name, e.item, c.name), 'category', c.name, 'qty', e.net_qty, 'unit', m.unit) ORDER BY e.serial)
            FROM entries e JOIN categories c ON c.id = e.category_id LEFT JOIN materials m ON m.id = e.material_id WHERE e.group_id = b.id) AS lines
    FROM bill_totals b LEFT JOIN suppliers s ON s.id = b.supplier_id LEFT JOIN users u ON u.id = b.paid_by`;

billsRouter.get('/', async (req, res) => {
  const f = zFilters.parse(req.query);
  const [day, serial] = f.cursor?.split('_') ?? [null, null];
  // Paid bills are looked up by the day they were paid.
  const params = [f.supplier ?? null, f.from ?? null, f.to ?? null, f.by ?? null, day, serial, f.status ?? null];
  const where = (dated: string) => `($1::bigint IS NULL OR b.supplier_id = $1) AND ($2::date IS NULL OR ${dated} >= $2) AND ($3::date IS NULL OR ${dated} <= $3) AND ($4::bigint IS NULL OR b.created_by = $4)`;
  const [rows, totals] = await Promise.all([
    many(
      pool,
      `${SELECT} WHERE ${where(f.status === 'paid' ? 'b.paid_on' : 'b.bill_date')} AND ($5::date IS NULL OR (b.bill_date, b.serial) < ($5::date, $6::bigint))
          AND ($7::text IS NULL OR ($7 = 'unpaid') = (b.due > 0)) ORDER BY b.bill_date DESC, b.serial DESC LIMIT 41`,
      params,
    ),
    one(pool, `SELECT coalesce(sum(b.due), 0) AS due, count(*) FILTER (WHERE b.due > 0) AS unpaid FROM bill_totals b WHERE ${where('b.bill_date')}`, params.slice(0, 4)),
  ]);
  const items = rows.slice(0, 40);
  const last = items.at(-1);
  res.json({ today: today(), items, totals, nextCursor: rows.length > 40 && last ? `${last.bill_date}_${last.serial}` : null });
});

const zPaid = z.object({
  paidOn: zPastDate,
  mode: z.enum(MODES).nullish().or(z.literal('').transform(() => null)),
  note: zText(300),
  proofId: z.uuid().nullish(),
});

/** Marks the whole bill as paid. Proof is optional. */
billsRouter.post('/:id/paid', allow('pay'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = zPaid.parse(req.body);
  await tx(async (db) => {
    await db.query('SELECT 1 FROM bills WHERE id = $1 FOR UPDATE', [id]);
    const bill = await one(db, 'SELECT * FROM bill_totals WHERE id = $1', [id]);
    if (!bill) throw new HttpError(404, 'Bill not found');
    if (bill.due <= 0) throw new HttpError(409, 'This bill has nothing left to pay');
    if (body.paidOn < bill.bill_date) throw new HttpError(400, `The bill is dated ${bill.bill_date}, so it can't be paid before that`);
    // Paying the rest of a part-paid bill keeps the earlier proof unless there is a new one.
    const proofId = (await checkProof(db, body.proofId, req.user.id)) ?? bill.paid_proof_id;
    await db.query('UPDATE bills SET paid_amount = $2, paid_on = $3, paid_mode = $4, paid_note = $5, paid_proof_id = $6, paid_by = $7 WHERE id = $1', [
      id, bill.amount, body.paidOn, body.mode ?? null, body.note, proofId, req.user.id,
    ]);
    await audit(db, req.user.id, 'bill.paid', { bill: `#${bill.serial}`, rupees: bill.due / 100, paidOn: body.paidOn, proof: Boolean(proofId) });
  });
  res.json({ ok: true });
});

/** Takes back a paid mark made by mistake; what it said stays in the audit log. */
billsRouter.delete('/:id/paid', allow('pay'), async (req, res) => {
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

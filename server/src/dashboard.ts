import { Router } from 'express';
import { z } from 'zod';
import { allow, can, requireAuth, requireCan } from './auth.ts';
import { many, one, pool } from './db.ts';
import { HttpError, ORDER_ERROR, inOrder, parseRange, today, zDate } from './lib.ts';
import { stockList, supplierList } from './masters.ts';
import { PERIODS, addDays, customBuckets, customRange, periodRange, previousRange, type Period } from './periods.ts';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const BUCKETS: Record<Period, number> = { day: 14, month: 12, quarter: 8, year: 5 };
const EXPIRY_DAYS = 90;

/** Spending is what was bought. Products used only change quantities, so they carry no price here. */
const totals = (from: string, to: string) =>
  one(
    pool,
    `SELECT coalesce(sum(amount) FILTER (WHERE type = 'purchase' AND qty IS NOT NULL), 0) AS stocked,
            coalesce(sum(amount) FILTER (WHERE type = 'purchase' AND qty IS NULL), 0) AS other,
            count(*) FILTER (WHERE seq = 0 AND type = 'purchase') AS added, count(*) FILTER (WHERE seq = 0 AND type = 'use') AS used,
            count(*) FILTER (WHERE seq > 0) AS adjustments,
            (SELECT coalesce(sum(paid_amount), 0) FROM bills WHERE paid_on BETWEEN $1 AND $2) AS paid
       FROM ledger WHERE day BETWEEN $1 AND $2`,
    [from, to],
  );

const zPeriod = z.object({ period: z.enum(PERIODS).default('month'), date: zDate.optional() });
const zChartDate = zDate.refine((s) => s >= '2000-01-01' && s < '2100-01-01', 'Choose a date from the year 2000 onwards');
const zCustom = z.object({ from: zChartDate, to: zChartDate }).refine(inOrder, ORDER_ERROR);

function choosePeriod(query: Record<string, unknown>, now: string) {
  if (query.period === 'custom') {
    const { from, to } = zCustom.parse(query);
    return { period: 'custom', ...customRange(from, to, now), buckets: customBuckets(from, to) };
  }
  const { period, date = now } = zPeriod.parse(query);
  const n = BUCKETS[period];
  return {
    period, range: periodRange(period, date), previous: previousRange(period, date, now),
    buckets: Array.from({ length: n }, (_, i) => periodRange(period, date, i - n + 1)),
  };
}

dashboardRouter.get('/dashboard', async (req, res) => {
  const now = today();
  const { period, range, previous, buckets } = choosePeriod(req.query, now);

  const [current, before, trend, byCategory, byPerson, used, stock, bills, toPay, expiring] = await Promise.all([
    totals(range.from, range.to),
    totals(previous.from, previous.to),
    many(
      pool,
      `SELECT b.ord, coalesce(sum(l.amount) FILTER (WHERE l.qty IS NOT NULL), 0) AS stocked,
              coalesce(sum(l.amount) FILTER (WHERE l.qty IS NULL), 0) AS other
         FROM unnest($1::date[], $2::date[]) WITH ORDINALITY AS b(f, t, ord) LEFT JOIN ledger l ON l.type = 'purchase' AND l.day BETWEEN b.f AND b.t
        GROUP BY b.ord ORDER BY b.ord`,
      [buckets.map((b) => b.from), buckets.map((b) => b.to)],
    ),
    many(
      pool,
      `SELECT c.id, c.name, sum(l.amount) AS amount FROM ledger l JOIN categories c ON c.id = l.category_id
        WHERE l.day BETWEEN $1 AND $2 AND l.type = 'purchase' GROUP BY c.id HAVING sum(l.amount) <> 0 ORDER BY amount DESC`,
      [range.from, range.to],
    ),
    // By who bought, so a correction made by someone else still counts for the buyer.
    many(
      pool,
      `SELECT u.id, u.name, sum(l.amount) AS amount FROM ledger l JOIN entries e ON e.id = l.entry_id JOIN users u ON u.id = e.created_by
        WHERE l.day BETWEEN $1 AND $2 AND l.type = 'purchase' GROUP BY u.id HAVING sum(l.amount) <> 0 ORDER BY amount DESC, u.name`,
      [range.from, range.to],
    ),
    many(
      pool,
      `SELECT m.id, m.name, m.unit, coalesce(sum(l.qty) FILTER (WHERE NOT r.allow_expired), 0) AS used,
              coalesce(sum(l.qty) FILTER (WHERE r.allow_expired), 0) AS lost
         FROM ledger l JOIN materials m ON m.id = l.material_id JOIN use_reasons r ON r.id = l.reason_id
        WHERE l.day BETWEEN $1 AND $2 GROUP BY m.id HAVING sum(l.qty) > 0 ORDER BY count(*) DESC, m.name LIMIT 8`,
      [range.from, range.to],
    ),
    stockList(),
    one(pool, 'SELECT coalesce(sum(due), 0) AS due, count(*) FILTER (WHERE due > 0) AS unpaid FROM bill_totals', []),
    // Whoever added a bill already paid for it. The admin sees what each person is owed; others see their own bills.
    can(req.user, 'admin')
      ? many(
          pool,
          `SELECT u.id, u.name, sum(b.due) AS due, count(*) AS count, sum(sum(b.due)) OVER () AS total, sum(count(*)) OVER () AS bills
             FROM bill_totals b JOIN users u ON u.id = b.created_by WHERE b.due > 0 GROUP BY u.id ORDER BY due DESC, u.name LIMIT 4`,
          [],
        )
      : can(req.user, 'purchase')
        ? many(
            pool,
            `SELECT b.id, b.bill_date, b.due, coalesce(s.name, m.name) AS name, sum(b.due) OVER () AS total, count(*) OVER () AS bills
               FROM bill_totals b JOIN entries e ON e.serial = b.serial JOIN materials m ON m.id = e.material_id LEFT JOIN suppliers s ON s.id = b.supplier_id
              WHERE b.due > 0 AND b.created_by = $1 ORDER BY b.bill_date, b.serial LIMIT 3`,
            [req.user.id],
          )
        : [],
    many(
      pool,
      `SELECT l.id, m.id AS material_id, m.name, m.unit, l.batch_no, l.expiry, l.on_hand FROM lots l JOIN materials m ON m.id = l.material_id
        WHERE l.on_hand > 0 AND l.expiry <= $1 ORDER BY l.expiry, l.id`,
      [addDays(now, EXPIRY_DAYS)],
    ),
  ]);

  res.json({
    today: now, period, range, previous, totals: current, before,
    trend: buckets.map((b, i) => ({ ...b, stocked: trend[i].stocked, other: trend[i].other })),
    byCategory, byPerson, used, expiring, bills,
    toPay: { total: toPay[0]?.total ?? 0, bills: toPay[0]?.bills ?? 0, items: toPay },
    stockValue: stock.reduce((s, m) => s + m.value, 0),
    // Expired stock can't be used, so it doesn't count towards the level.
    lowStock: stock.filter((m) => m.active && m.min_stock > 0 && m.on_hand - m.expired <= m.min_stock),
  });
});

/* ---- CSV exports (open directly in Excel) ---- */
function csv(headers: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v);
    // A leading quote stops spreadsheets from running text as a formula.
    const s = /^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

dashboardRouter.get('/export/:what', allow('export'), async (req, res) => {
  const range = parseRange(req.query);
  const dated = Boolean(range.from || range.to);
  let out: string;
  if (req.params.what === 'ledger') {
    const rows = await many(
      pool,
      `SELECT l.*, c.name AS category, m.name AS material, m.unit, s.name AS supplier, t.batch_no, r.name AS reason, e.party, b.reference, u.name AS by
         FROM ledger l JOIN entries e ON e.id = l.entry_id LEFT JOIN bills b ON b.id = e.bill_id JOIN users u ON u.id = l.created_by
         LEFT JOIN categories c ON c.id = l.category_id LEFT JOIN materials m ON m.id = l.material_id
         LEFT JOIN suppliers s ON s.id = l.supplier_id LEFT JOIN lots t ON t.id = e.lot_id
         LEFT JOIN use_reasons r ON r.id = l.reason_id
        WHERE l.day BETWEEN $1 AND $2 ORDER BY l.day, l.serial, l.seq`,
      [range.from ?? '-infinity', range.to ?? 'infinity'],
    );
    out = csv(
      ['Date', 'No.', 'Type', 'Line', 'Category', 'Product', 'Batch', 'Quantity', 'Unit', 'Amount (Rs)', 'Supplier', 'Used by', 'Bill no.', 'Note / reason', 'Proof', 'By'],
      rows.map((r) => [
        r.day, r.seq ? `${r.serial}.${r.seq}` : String(r.serial), r.type === 'use' ? r.reason : r.type === 'purchase' ? (r.qty === null ? 'Expense' : 'Added') : 'Old stock entry', r.seq === 0 ? 'Entry' : r.amount < 0 || r.qty < 0 ? 'Reversal' : 'Correction',
        r.category, r.material, r.batch_no, r.type === 'use' && r.qty ? -r.qty : r.qty, r.unit, r.type === 'use' ? null : r.amount / 100, r.supplier, r.party, r.reference, r.remark, r.proof_id ? 'Yes' : 'No', r.by,
      ]),
    );
  } else if (req.params.what === 'stock') {
    out = csv(
      ['Product', 'Category', 'In stock', 'Unit', 'Of which expired', 'Low-stock level', 'Value (Rs)', 'Next expiry', ...(dated ? ['In during dates', 'Out during dates'] : [])],
      (await stockList(range)).map((m) => [m.name, m.category, m.on_hand, m.unit, m.expired, m.min_stock, m.value / 100, m.next_expiry, ...(dated ? [m.moved_in, m.moved_out] : [])]),
    );
  } else if (req.params.what === 'bills') {
    const rows = await many(
      pool,
      `SELECT b.*, s.name AS supplier, u.name AS by FROM bill_totals b JOIN users u ON u.id = b.created_by LEFT JOIN suppliers s ON s.id = b.supplier_id WHERE b.bill_date BETWEEN $1 AND $2 ORDER BY b.bill_date, b.serial`,
      [range.from ?? '-infinity', range.to ?? 'infinity'],
    );
    out = csv(
      ['Bill date', 'Entry no.', 'Paid by', 'Supplier', 'Amount (Rs)', 'Paid back (Rs)', 'Still owed (Rs)', 'Paid back on', 'Payment mode', 'Payment note', 'Payment proof'],
      rows.map((b) => [b.bill_date, b.serial, b.by, b.supplier, b.amount / 100, b.paid_amount / 100, b.due / 100, b.paid_on, b.paid_mode, b.paid_note, b.paid_on ? (b.paid_proof_id ? 'Yes' : 'No') : null]),
    );
  } else if (req.params.what === 'suppliers') {
    requireCan(req.user, 'view');
    out = csv(
      ['Supplier', 'Phone', 'GSTIN', dated ? 'Purchased during dates (Rs)' : 'Purchased (Rs)', 'Bills', 'Last purchase'],
      (await supplierList(range)).map((s) => [s.name, s.phone, s.gstin, s.purchased / 100, s.bills, s.last_on]),
    );
  } else throw new HttpError(404, 'Unknown export');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.what}-${today()}.csv"` }).send(out);
});

import { Router } from 'express';
import { z } from 'zod';
import { allow, requireAuth } from './auth.ts';
import { many, one, pool } from './db.ts';
import { HttpError, ORDER_ERROR, inOrder, parseRange, today, zDate } from './lib.ts';
import { stockList, supplierDues } from './masters.ts';
import { PERIODS, addDays, customBuckets, customRange, periodRange, previousRange, type Period } from './periods.ts';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const BUCKETS: Record<Period, number> = { day: 14, month: 12, quarter: 8, year: 5 };
const EXPIRY_DAYS = 90;

const totals = (from: string, to: string) =>
  one(
    pool,
    `SELECT ${['purchase', 'expense', 'payment', 'issue', 'wastage']
      .map((t) => `coalesce(sum(amount) FILTER (WHERE type = '${t}'), 0) AS ${t}`)
      .join(', ')},
            count(*) FILTER (WHERE seq = 0) AS entries, count(*) FILTER (WHERE seq > 0) AS adjustments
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

  const [current, before, trend, byCategory, topUsed, stock, dues, expiring] = await Promise.all([
    totals(range.from, range.to),
    totals(previous.from, previous.to),
    many(
      pool,
      `SELECT b.ord, coalesce(sum(l.amount) FILTER (WHERE l.type = 'purchase'), 0) AS purchase,
              coalesce(sum(l.amount) FILTER (WHERE l.type = 'expense'), 0) AS expense
         FROM unnest($1::date[], $2::date[]) WITH ORDINALITY AS b(f, t, ord) LEFT JOIN ledger l ON l.day BETWEEN b.f AND b.t
        GROUP BY b.ord ORDER BY b.ord`,
      [buckets.map((b) => b.from), buckets.map((b) => b.to)],
    ),
    many(
      pool,
      `SELECT c.id, c.name, c.kind, sum(l.amount) AS amount FROM ledger l JOIN categories c ON c.id = l.category_id
        WHERE l.day BETWEEN $1 AND $2 AND l.type IN ('purchase', 'expense') GROUP BY c.id HAVING sum(l.amount) <> 0 ORDER BY amount DESC`,
      [range.from, range.to],
    ),
    many(
      pool,
      `SELECT m.id, m.name, m.unit, sum(l.qty) AS qty, sum(l.amount) AS amount FROM ledger l JOIN materials m ON m.id = l.material_id
        WHERE l.day BETWEEN $1 AND $2 AND l.type = 'issue' GROUP BY m.id HAVING sum(l.amount) > 0 ORDER BY amount DESC LIMIT 6`,
      [range.from, range.to],
    ),
    stockList(),
    supplierDues(),
    many(
      pool,
      `SELECT l.id, m.id AS material_id, m.name, m.unit, l.batch_no, l.expiry, l.on_hand FROM lots l JOIN materials m ON m.id = l.material_id
        WHERE l.on_hand > 0 AND l.expiry <= $1 ORDER BY l.expiry, l.id`,
      [addDays(now, EXPIRY_DAYS)],
    ),
  ]);

  res.json({
    today: now, period, range, previous, totals: current, before,
    trend: buckets.map((b, i) => ({ ...b, purchase: trend[i].purchase, expense: trend[i].expense })),
    byCategory, topUsed, expiring,
    stockValue: stock.reduce((s, m) => s + m.value, 0),
    // Expired stock can't be used, so it doesn't count towards the level.
    lowStock: stock.filter((m) => m.active && m.min_stock > 0 && m.on_hand - m.expired <= m.min_stock),
    dues: { total: dues.reduce((s, d) => s + Math.max(d.due, 0), 0), suppliers: dues.filter((d) => d.due > 0).slice(0, 5) },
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
      `SELECT l.*, c.name AS category, m.name AS material, m.unit, s.name AS supplier, t.batch_no, e.party, e.reference, e.payment_mode, u.name AS by
         FROM ledger l JOIN entries e ON e.id = l.entry_id JOIN users u ON u.id = l.created_by
         LEFT JOIN categories c ON c.id = l.category_id LEFT JOIN materials m ON m.id = l.material_id
         LEFT JOIN suppliers s ON s.id = l.supplier_id LEFT JOIN lots t ON t.id = e.lot_id
        WHERE l.day BETWEEN $1 AND $2 ORDER BY l.day, l.serial, l.seq`,
      [range.from ?? '-infinity', range.to ?? 'infinity'],
    );
    out = csv(
      ['Date', 'No.', 'Type', 'Line', 'Category', 'Material', 'Batch', 'Quantity', 'Unit', 'Amount (Rs)', 'Supplier', 'Issued / paid to', 'Reference', 'Payment mode', 'Note / reason', 'Proof', 'By'],
      rows.map((r) => [
        r.day, r.seq ? `${r.serial}.${r.seq}` : String(r.serial), r.type, r.seq === 0 ? 'Entry' : r.amount < 0 || r.qty < 0 ? 'Reversal' : 'Correction',
        r.category, r.material, r.batch_no, r.qty, r.unit, r.amount / 100, r.supplier, r.party, r.reference, r.payment_mode, r.remark, r.proof_id ? 'Yes' : 'No', r.by,
      ]),
    );
  } else if (req.params.what === 'stock') {
    out = csv(
      ['Material', 'Category', 'In stock', 'Unit', 'Of which expired', 'Low-stock level', 'Value (Rs)', 'Next expiry', ...(dated ? ['In during dates', 'Out during dates'] : [])],
      (await stockList(range)).map((m) => [m.name, m.category, m.on_hand, m.unit, m.expired, m.min_stock, m.value / 100, m.next_expiry, ...(dated ? [m.moved_in, m.moved_out] : [])]),
    );
  } else if (req.params.what === 'dues') {
    out = csv(
      ['Supplier', 'Phone', 'GSTIN', ...(dated ? ['Purchased during dates (Rs)', 'Paid during dates (Rs)', 'Due today (Rs)'] : ['Purchased (Rs)', 'Paid (Rs)', 'Due (Rs)'])],
      (await supplierDues(range)).map((s) => [s.name, s.phone, s.gstin, s.purchased / 100, s.paid / 100, s.due / 100]),
    );
  } else throw new HttpError(404, 'Unknown export');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.what}-${today()}.csv"` }).send(out);
});

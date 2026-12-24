import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PNG, start, type Client } from './helpers.ts';

let s: Awaited<ReturnType<typeof start>>;
let c: Client;
let supplier: number, cat: number, repairs: number, proofId: string;
const reasons: Record<string, number> = {};
let today: string;
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  s = await start('stock');
  c = await s.login('admin', 'admin-pass');
  const meta = (await c.get('/meta')).body;
  today = meta.today;
  cat = meta.categories.find((x: any) => x.name === 'Medicines').id;
  repairs = (await c.post('/materials', { name: 'AC repair', category_id: meta.categories.find((x: any) => x.name === 'Repairs').id })).body.id;
  for (const r of meta.reasons) reasons[r.name] = r.id;
  supplier = (await c.post('/suppliers', { name: 'MedSupply' })).body.id;
  proofId = (await c.upload(PNG)).body.id;
});
after(() => s.stop());

let n = 0;
const material = async (extra = {}) =>
  (await c.post('/materials', { name: `Item ${++n}`, category_id: cat, unit: 'strip', min_stock: '0', ...extra })).body.id as number;
const buy = async (materialId: number, qty: string, amount: string, extra: object = {}, date = today) => {
  const r = await c.send('/entries', { type: 'purchase', date, supplierId: supplier, proofId, lines: [{ materialId, qty, amount, ...extra }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.entries[0].id as number;
};
const issue = (materialId: number, qty: string, extra = {}) =>
  c.send('/entries', { type: 'use', date: today, materialId, qty, reasonId: reasons.Used, ...extra });
/** Takes away the given quantity and amount, or adds them with `add`. */
const adjust = (id: number, { add, qty, amount, ...b }: { add?: boolean; qty?: string; amount?: string; reason?: string }) => {
  const signed = (s?: string) => s && (add ? s : `-${s}`);
  return c.send(`/entries/${id}/adjustments`, { reason: 'test', qty: signed(qty), amount: signed(amount), ...b });
};
const stock = async (id: number) => (await c.get('/stock')).body.find((m: any) => m.id === id);
const entry = async (id: number) => (await c.get(`/entries/${id}`)).body.entry;

test('issues the earliest expiry first, split per batch, at each batch cost', async () => {
  const m = await material({ track_expiry: true });
  await buy(m, '10', '200', { expiry: day(200) });
  await buy(m, '10', '100', { expiry: day(20) });
  const r = await issue(m, '12');
  assert.equal(r.status, 201);
  const rows = await Promise.all(r.body.entries.map((e: any) => entry(e.id)));
  assert.deepEqual(rows.map((e) => [e.expiry, e.qty, e.amount]), [[day(20), 10, 10000], [day(200), 2, 4000]]);
  const st = await stock(m);
  assert.deepEqual([st.on_hand, st.value], [8, 16000]);
});

test('expired stock cannot be used but can be wasted', async () => {
  const m = await material({ track_expiry: true });
  await buy(m, '5', '50', { expiry: day(-1) }, day(-30));
  const r = await issue(m, '1');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Only 0/);
  assert.equal((await issue(m, '5', { reasonId: reasons.Wastage, note: 'Expired' })).status, 201);
  assert.equal((await stock(m)).on_hand, 0);
});

test('expiry is required where configured, a bill photo never', async () => {
  const m = await material({ track_expiry: true });
  const body = { type: 'purchase', date: today, supplierId: supplier, lines: [{ materialId: m, qty: '1', amount: '1' }] };
  assert.match((await c.send('/entries', body)).body.error, /expiry/);
  assert.equal((await c.send('/entries', { ...body, lines: [{ ...body.lines[0], expiry: day(9) }] })).status, 201);
});

test('stock cannot be issued before it was received', async () => {
  const m = await material();
  await buy(m, '5', '50');
  assert.equal((await issue(m, '1', { date: day(-1) })).status, 400);
});

test('corrections of a purchase change stock, money and dues together', async () => {
  const m = await material();
  const due = async () => (await c.get(`/bills?supplier=${supplier}`)).body.totals.due;
  const start = await due();
  const p = await buy(m, '50', '5000');
  const r = await adjust(p, { qty: '5', amount: '500' });
  assert.match(r.body.label, /^#\d+\.1$/);
  let e = await entry(p);
  assert.deepEqual([e.net_qty, e.net_amount, e.qty, e.amount, e.adj_count], [45, 450000, 50, 500000, 1]);
  assert.equal((await stock(m)).on_hand, 45);
  assert.equal((await due()) - start, 450000);
  assert.equal((await adjust(p, { amount: '90' })).status, 201);
  e = await entry(p);
  assert.deepEqual([e.net_qty, e.net_amount], [45, 441000]);
  assert.equal((await stock(m)).value, 441000);
  const fix = await adjust(p, { add: true, qty: '1', amount: '100' });
  assert.deepEqual([fix.body.net_qty, fix.body.net_amount, fix.body.adj_count], [46, 451000, 3]);
  assert.equal((await stock(m)).on_hand, 46);
});

test('a correction cannot exceed the net or take back used stock', async () => {
  const m = await material();
  const p = await buy(m, '10', '100');
  await issue(m, '8');
  assert.match((await adjust(p, { qty: '3', amount: '0' })).body.error, /Only 2/);
  assert.match((await adjust(p, { amount: '100.01' })).body.error, /only ₹100 left/);
  assert.match((await adjust(p, { qty: '11' })).body.error, /only 10 left/);
  assert.equal((await adjust(p, {})).status, 400);
  assert.equal((await adjust(p, { qty: '1', reason: '  ' })).status, 400);
  assert.equal((await entry(p)).adj_count, 0);
  // Fewer items at a higher price, in one correction.
  assert.equal((await c.send(`/entries/${p}/adjustments`, { qty: '-1', amount: '12.50', reason: 'Bill misread' })).status, 201);
  assert.deepEqual([(await entry(p)).net_qty, (await entry(p)).net_amount], [9, 11250]);
});

test('issue reversal returns stock at its issued cost and ignores a typed amount', async () => {
  const m = await material();
  await buy(m, '3', '100');
  const id = (await issue(m, '3')).body.entries[0].id;
  assert.equal((await adjust(id, { qty: '1', amount: '99' })).status, 201);
  assert.equal((await entry(id)).net_amount, 6667);
  assert.equal((await adjust(id, { qty: '2' })).status, 201);
  const e = await entry(id);
  assert.deepEqual([e.net_qty, e.net_amount], [0, 0]);
  assert.deepEqual([(await stock(m)).on_hand, (await stock(m)).value], [3, 10000]);
  assert.equal((await adjust(id, { qty: '1' })).status, 400);
  assert.equal((await adjust(id, { add: true, qty: '4' })).status, 400); // only 3 in stock
  assert.equal((await adjust(id, { add: true, qty: '1' })).body.net_amount, 3333);
});

test('parallel issues never oversell; parallel reversals never go below zero', async () => {
  const m = await material();
  const p = await buy(m, '10', '100');
  const issues = await Promise.all(Array.from({ length: 15 }, () => issue(m, '1')));
  assert.equal(issues.filter((r) => r.status === 201).length, 10);
  assert.equal((await stock(m)).on_hand, 0);
  const revs = await Promise.all(Array.from({ length: 8 }, () => adjust(p, { amount: '30' })));
  assert.equal(revs.filter((r) => r.status === 201).length, 3);
  assert.equal((await entry(p)).net_amount, 1000);
});

test('the same form submitted twice is saved once', async () => {
  const m = await material();
  await buy(m, '10', '100');
  const body = { requestId: randomUUID(), type: 'use', date: today, materialId: m, qty: '2', reasonId: reasons.Used };
  const [a, b] = await Promise.all([c.post('/entries', body), c.post('/entries', body)]);
  assert.deepEqual(a.body, b.body);
  assert.equal((await stock(m)).on_hand, 8);
});

test('a reversal counts on the day it is made, not in the original period', async () => {
  const old = day(-400);
  const read = async (date: string) => (await c.get(`/dashboard?period=day&date=${date}`)).body.totals.other;
  const id = (await c.send('/entries', { type: 'purchase', date: old, lines: [{ materialId: repairs, amount: '1000' }] })).body.entries[0].id;
  const beforeToday = await read(today);
  await adjust(id, { amount: '250' });
  assert.equal(await read(old), 100000);
  assert.equal((await read(today)) - beforeToday, -25000);
  assert.equal((await entry(id)).net_amount, 75000);
});

test('the database itself refuses edits and deletes', async () => {
  for (const sql of [
    'UPDATE entries SET amount = 1', 'DELETE FROM entries', 'TRUNCATE entries CASCADE', 'UPDATE adjustments SET amount = 1',
    'DELETE FROM adjustments', "UPDATE lots SET expiry = '2030-01-01'", "UPDATE bills SET bill_date = '2030-01-01'", 'DELETE FROM bills', 'DELETE FROM audit_log',
  ])
    await assert.rejects(s.pool.query(sql), /permanent/, sql);
});

test('batches always equal the sum of the ledger, and numbers have no gaps', async () => {
  const { rows } = await s.pool.query(`
    SELECT l.id FROM lots l JOIN entries e ON e.lot_id = l.id JOIN ledger g ON g.entry_id = e.id
     GROUP BY l.id HAVING l.on_hand <> sum(CASE WHEN g.type = 'use' THEN -g.qty ELSE g.qty END)`);
  assert.equal(rows.length, 0);
  const g = (await s.pool.query('SELECT count(*) n, max(serial) m FROM entries')).rows[0];
  assert.equal(g.n, g.m);
});

test('date filters: movements and supplier totals follow the dates; stock and dues stay current', async () => {
  const m = await material();
  const sup = (await c.post('/suppliers', { name: 'Dated' })).body.id;
  const id = await buy(m, '10', '100', {}, day(-20));
  const r = await c.send('/entries', { type: 'purchase', date: day(-20), supplierId: sup, proofId: (await c.upload(PNG)).body.id, lines: [{ materialId: m, qty: '4', amount: '40' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await issue(m, '3');
  await adjust(id, { qty: '2', amount: '20' });
  const at = async (from: number, to: number) => {
    const q = `?from=${day(from)}&to=${day(to)}`;
    const x = (await c.get(`/stock${q}`)).body.find((s: any) => s.id === m);
    const y = (await c.get(`/suppliers${q}`)).body.find((s: any) => s.id === sup);
    return [x.moved_in, x.moved_out, x.on_hand, y.purchased, y.bills];
  };
  assert.deepEqual(await at(-30, -10), [14, 0, 9, 4000, 1]);
  assert.deepEqual(await at(0, 0), [-2, 3, 9, 0, 0]); // a reversal counts on the day it is made
  assert.equal((await c.get(`/dashboard?period=custom&from=${day(-20)}&to=${day(-20)}`)).body.trend.length, 1);
  assert.match((await c.get(`/export/stock?from=${day(-30)}&to=${day(-10)}`)).body, /In during dates/);
  assert.doesNotMatch((await c.get('/export/stock')).body, /In during dates/);
  assert.ok((await c.get(`/audit?from=${today}&to=${today}`)).body.items.length > 0);
  assert.equal((await c.get(`/audit?to=${day(-1)}`)).body.items.length, 0);
  for (const p of ['/stock', '/suppliers', '/audit', '/entries', '/export/ledger', '/dashboard'])
    assert.equal((await c.get(`${p}?period=custom&from=2026-02-02&to=2026-02-01`)).status, 400, p);
  assert.equal((await c.get('/dashboard?period=custom')).status, 400);
});

test('a bill can mix products and costs that never enter the inventory', async () => {
  const m = await material();
  const lines = [{ materialId: m, qty: '2', amount: '50' }, { materialId: repairs, amount: '700' }];
  const body = { type: 'purchase', date: today, supplierId: supplier, proofId, reference: 'MIX', lines };
  const before = (await c.get('/stock')).body.length;
  const r = await c.send('/entries', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const e = await entry(r.body.entries[1].id);
  assert.deepEqual([e.material, e.unit, e.qty, e.net_amount], ['AC repair', null, null, 70000]);
  assert.deepEqual([(await stock(m)).on_hand, (await c.get('/stock')).body.length], [2, before]);
  // What is kept in the inventory needs a quantity and a supplier; an expense needs neither, and never shows as stock.
  assert.match((await c.send('/entries', { ...body, lines: [{ materialId: m, amount: '5' }] })).body.error, /quantity/);
  assert.match((await c.send('/entries', { ...body, supplierId: null })).body.error, /supplier/);
  assert.equal((await c.send('/entries', { ...body, supplierId: null, lines: [lines[1]] })).status, 201);
  assert.match((await c.send('/entries', { ...body, lines: [{ amount: '5' }] })).body.error, /category and product/);
  assert.equal(await stock(repairs), undefined);
  assert.match((await c.post('/materials', { name: 'No unit', category_id: cat })).body.error, /unit/);
  assert.match((await c.put(`/materials/${repairs}`, { name: 'AC repair', category_id: cat, unit: 'box' })).body.error, /move/);
});

test('using products changes quantity, never spending', async () => {
  const m = await material();
  await buy(m, '10', '1000');
  const spend = async () => { const t = (await c.get('/dashboard')).body.totals; return t.stocked + t.other; };
  const before = await spend();
  const donated = (await c.post('/reasons', { name: 'Donated' })).body.id;
  assert.equal((await issue(m, '3', { reasonId: donated })).status, 201);
  assert.equal(await spend(), before);
  assert.equal((await stock(m)).on_hand, 7);
  const { product } = (await c.get(`/products/${m}`)).body;
  assert.deepEqual([product.added, product.used, product.on_hand], [10, 3, 7]);
  assert.equal((await issue(m, '1', { reasonId: null })).status, 400);
});

test('bills: marked paid with optional proof, and taken back', async () => {
  const sup = (await c.post('/suppliers', { name: 'Bills Co' })).body.id;
  const m = await material();
  const e = (await c.send('/entries', { type: 'purchase', date: day(-3), supplierId: sup, proofId, lines: [{ materialId: m, qty: '1', amount: '500' }] })).body.entries[0].id;
  const list = async (q = '') => (await c.get(`/bills?supplier=${sup}${q}`)).body;
  let [b] = (await list('&status=unpaid')).items;
  assert.deepEqual([b.amount, b.due, b.lines.length], [50000, 50000, 1]);
  const paid = `/bills/${b.id}/paid`;
  assert.match((await c.post(paid, { paidOn: day(-4) })).body.error, /before/);
  assert.equal((await c.post(paid, { paidOn: today })).status, 200);
  assert.equal((await c.post(paid, { paidOn: today })).status, 409);
  [b] = (await list('&status=paid')).items;
  assert.deepEqual([b.due, b.paid_on, b.paid_proof_id, b.paid_by_name], [0, today, null, 'Administrator']);
  await c.del(paid);
  assert.equal((await c.post(paid, { paidOn: today, mode: 'upi', proofId: (await c.upload(PNG)).body.id })).status, 200);
  assert.ok((await list()).items[0].paid_proof_id);
  await adjust(e, { amount: '20' }); // a refund after paying leaves nothing due
  assert.equal((await list()).totals.due, 0);
  assert.equal((await fetch(s.base + paid, { method: 'DELETE' })).status, 401);
  assert.equal((await c.del(paid)).status, 200);
  assert.equal((await list()).totals.due, 48000);
  assert.equal((await c.del(paid)).status, 409);
});

test('price history and alerts follow the price per unit, after reversals', async () => {
  const m = await material();
  await buy(m, '10', '100', {}, day(-9));
  await buy(m, '20', '200', {}, day(-6)); // same price: no alert
  await buy(m, '10', '120', {}, day(-3));
  const last = await buy(m, '4', '56');
  const alerts = async (q = '') => (await c.get(`/alerts?material=${m}${q}`)).body.items.filter((a: any) => a.price).map((a: any) => [a.previous, a.price]);
  assert.deepEqual(await alerts(), [[1200, 1400], [1000, 1200]]);
  assert.deepEqual(await alerts('&kind=lower'), []);
  assert.deepEqual(await alerts(`&from=${today}`), [[1200, 1400]]);
  assert.deepEqual((await c.get(`/alerts?material=${m}`)).body.items[0].trend, [1000, 1000, 1200, 1400]);
  assert.deepEqual((await c.get(`/products/${m}`)).body.history.map((h: any) => [h.qty, h.price]), [[10, 1000], [20, 1000], [10, 1200], [4, 1400]]);
  await adjust(last, { amount: '8', reason: 'Refund' });
  assert.deepEqual(await alerts(), [[1000, 1200]]);
  const [change] = (await c.get(`/alerts?material=${m}&kind=changed`)).body.items;
  assert.deepEqual([change.entry_id, change.seq, change.amount, change.reason, change.user_name], [last, 1, -800, 'Refund', 'Administrator']);
});

test('alerts are unread until opened, and never for what you did yourself', async () => {
  await c.post('/users', { username: 'buyer', name: 'Buyer', permissions: ['purchase'], password: 'password-1' });
  const buyer = await s.login('buyer', 'password-1');
  const unread = async () => (await c.get('/changes')).body.unread;
  const m = await material();
  await buy(m, '1', '10');
  await buy(m, '1', '20'); // own price change
  assert.equal(await unread(), 0);
  const r = await buyer.send('/entries', { type: 'purchase', date: today, supplierId: supplier, proofId: (await buyer.upload(PNG)).body.id, lines: [{ materialId: m, qty: '1', amount: '30' }] });
  const theirs = `/entries/${r.body.entries[0].id}/adjustments`;
  assert.equal((await buyer.send(theirs, { amount: '-1', reason: 'typo' })).status, 201);
  assert.equal(await unread(), 2);
  const { now, items } = (await c.get('/alerts')).body;
  assert.equal(items.filter((a: any) => a.unread).length, 2);
  assert.equal((await c.post('/alerts/seen', { at: now })).status, 200);
  assert.equal(await unread(), 0);
  // The buyer is told what is unpaid on their own bills only.
  const people = async () => (await c.get('/bills?status=unpaid')).body.people;
  const owed = (await people()).find((x: any) => x.due === 2900);
  assert.equal(owed.bills, 1);
  const mine = (await buyer.get('/dashboard')).body.toPay;
  assert.deepEqual([mine.bills, mine.total], [1, 2900]);
  const all = (await c.get('/dashboard')).body.toPay;
  assert.ok(all.bills > 1 && all.items.some((x: any) => x.name === owed.name && x.due === 2900));
  // Spending by person adds up to the period's total, and follows its dates.
  const d = (await c.get(`/dashboard?period=custom&from=${today}&to=${today}`)).body;
  assert.equal(d.byPerson.find((x: any) => x.name === owed.name).amount, 2900);
  assert.equal(d.byPerson.reduce((n: number, x: any) => n + x.amount, 0), d.totals.stocked + d.totals.other);
  assert.deepEqual((await c.get(`/dashboard?period=custom&from=${day(-650)}&to=${day(-649)}`)).body.byPerson, []);
  // Each bill is paid on its own; there is no way to pay several at once.
  const second = await buyer.send('/entries', { type: 'purchase', date: today, supplierId: supplier, proofId: (await buyer.upload(PNG)).body.id, lines: [{ materialId: m, qty: '1', amount: '30' }] });
  assert.equal(second.status, 201);
  assert.equal((await c.post('/bills/pay-back', { userId: owed.id, total: 5900, paidOn: today })).status, 404);
  const others = (await people()).length;
  const unpaid = (await c.get(`/bills?status=unpaid&by=${owed.id}`)).body.items;
  assert.equal(unpaid.length, 2);
  const pay = { paidOn: today, proofId: (await c.upload(PNG)).body.id };
  assert.equal((await buyer.post(`/bills/${unpaid[0].id}/paid`, pay)).status, 403);
  assert.match((await c.post(`/bills/${unpaid[0].id}/paid`, { ...pay, paidOn: day(-1) })).body.error, /can't be paid before/);
  assert.equal((await c.post(`/bills/${unpaid[0].id}/paid`, pay)).status, 200);
  assert.equal((await people()).find((x: any) => x.id === owed.id).due, 5900 - unpaid[0].due);
  assert.equal((await c.post(`/bills/${unpaid[1].id}/paid`, pay)).status, 200);
  assert.equal((await people()).length, others - 1);
  assert.equal((await buyer.get('/dashboard')).body.toPay.bills, 0);
});

test('transactions can be narrowed to inventory products or other expenses', async () => {
  for (const [q, product] of [['1', true], ['0', false]] as const) {
    const { items } = (await c.get(`/entries?type=purchase&stocked=${q}`)).body;
    assert.ok(items.length && items.every((e: any) => (e.qty !== null) === product));
  }
});

test('unused products, suppliers and categories can be deleted; used ones cannot', async () => {
  const m = await material();
  assert.equal((await c.del(`/materials/${m}`)).status, 200);
  assert.equal((await c.del(`/materials/${m}`)).status, 404);
  const used = await material();
  await buy(used, '1', '1');
  for (const p of [`/materials/${used}`, `/suppliers/${supplier}`, `/categories/${cat}`]) {
    const r = await c.del(p);
    assert.equal(r.status, 409, p);
    assert.match(r.body.error, /used in transactions/);
  }
});

test('filters combine', async () => {
  const buyer = await s.login('buyer', 'password-1');
  const { people } = (await buyer.get('/meta')).body;
  const id = people.find((p: any) => p.name === 'Buyer').id;
  const list = async (q: string) => (await c.get(`/entries?${q}`)).body.items;
  const [e, ...rest] = await list(`by=${id}&adjusted=1&type=purchase&proof=1&supplier=${supplier}&category=${cat}`);
  assert.deepEqual([e.created_by, e.adj_count, rest.length], [id, 1, 0]);
  assert.equal((await list(`by=${id}&proof=0`)).length, 0);
  const alerts = async (q: string) => (await c.get(`/alerts?${q}`)).body;
  assert.equal((await alerts(`by=${id}&kind=changed&category=${cat}&supplier=${supplier}&material=${e.material_id}`)).items.length, 1);
  assert.equal((await alerts(`by=${id}&material=${repairs}`)).items.length, 0);
  assert.equal((await c.get(`/bills?by=${id}&category=${cat}&status=paid`)).body.items.length, 2);
  assert.equal((await c.get(`/bills?by=${id}&category=999`)).body.totals.unpaid, 0);
  const audit = async (q: string) => (await c.get(`/audit?${q}`)).body.items;
  assert.equal((await audit(`user=${id}&action=entry.correction&q=typo&from=${today}`)).length, 1);
  assert.equal((await audit(`user=${id}&action=entry.correction&q=100%25`)).length, 0);
  assert.ok((await audit('action=login')).every((a: any) => a.action === 'login'));
});

test('each filter offers only what fits the others', async () => {
  const get = async (p: string) => (await c.get(p)).body.facets as Record<string, string[]>;
  const all = await get('/entries');
  assert.ok(all.material.includes(String(repairs)) && all.kind.includes('s1') && all.kind.includes('use'));
  // Other expenses: no inventory products, no inventory categories.
  const other = await get('/entries?type=purchase&stocked=0');
  assert.deepEqual(other.material, [String(repairs)]);
  assert.ok(!other.category.includes(String(cat)));
  assert.ok(other.kind.includes('s1')); // its own dropdown can still be changed
  // And the other way round: a product that is an expense leaves only expense kinds.
  assert.deepEqual((await get(`/entries?material=${repairs}`)).kind.sort(), ['purchase', 's0']);
  assert.ok((await get(`/entries?category=${cat}`)).material.every((m) => m !== String(repairs)));
  // Every offered choice gives at least one row.
  for (const m of (await get(`/entries?type=use&category=${cat}`)).material.slice(0, 5)) assert.ok((await c.get(`/entries?type=use&category=${cat}&material=${m}`)).body.items.length);
  assert.ok(!(await get(`/bills?supplier=${supplier}&category=${cat}`)).supplier.includes('null'));
  assert.deepEqual((await get('/alerts?kind=higher')).category, [String(cat)]);
  assert.ok((await get('/audit?action=login')).user.length >= 1);
  assert.equal((await get('/entries?from=1999-01-01&to=1999-01-02')).category.length, 0);
});

test('lists come in pages, and sorting covers the whole list, not just one page', async () => {
  const flip = <T>(a: T[]) => [...a].reverse();
  const lists: [string, Record<string, (r: any) => unknown>][] = [
    ['/entries', { date: (r) => r.entry_date, price: (r) => (r.type === 'use' ? null : r.net_amount), qty: (r) => r.net_qty }],
    ['/bills', { date: (r) => r.bill_date, amount: (r) => r.amount }],
    ['/audit', { when: (r) => r.id }],
  ];
  for (const [path, sorts] of lists) for (const [sort, value] of Object.entries(sorts)) for (const dir of ['asc', 'desc']) {
    const rows: any[] = [];
    let total = 1;
    for (let page = 1; rows.length < total; page++) {
      const { body } = await c.get(`${path}?sort=${sort}&dir=${dir}&page=${page}`);
      assert.ok(body.items.length > 0 && body.items.length <= 20, `${path} ${sort} page ${page}`);
      rows.push(...body.items);
      total = body.total;
    }
    assert.equal(new Set(rows.map((r) => r.id)).size, total, `${path} ${sort} ${dir}: each row once`);
    const got = rows.map(value).filter((v) => v !== null);
    const want = [...got].sort((a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0));
    assert.deepEqual(got, dir === 'asc' ? want : flip(want), `${path} ${sort} ${dir}`);
    assert.ok(rows.map(value).slice(got.length).every((v) => v === null), `${path} ${sort} ${dir}: blanks last`);
  }
  assert.deepEqual((await c.get('/bills?page=9999')).body.items, []);
  assert.equal((await c.get('/entries?sort=id;drop')).status, 400);
  assert.equal((await c.get('/entries?page=0')).status, 400);
});

test('the version changes with every save, and only then', async () => {
  const version = async () => (await c.get('/changes')).body.version;
  let last = await version();
  for (const p of ['/entries', '/stock', '/dashboard', '/alerts']) await c.get(p);
  assert.equal(await version(), last);
  const m = await material();
  const saves: [string, () => Promise<any>][] = [
    ['purchase', () => buy(m, '5', '50')],
    ['use', () => c.send('/entries', { type: 'use', date: today, materialId: m, qty: '1', reasonId: reasons.Used })],
    ['product', () => c.post('/materials', { name: 'Version test', category_id: cat, unit: 'box', min_stock: '0' })],
    ['user', () => c.post('/users', { username: 'version', name: 'Version', permissions: [], password: 'password-1' })],
    ['paid', async () => c.post(`/bills/${(await c.get('/bills?status=unpaid')).body.items[0].id}/paid`, { paidOn: today })],
  ];
  for (const [what, save] of saves) {
    await save();
    const next = await version();
    assert.notEqual(next, last, what);
    last = next;
  }
});

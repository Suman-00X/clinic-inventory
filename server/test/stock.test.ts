import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PNG, start, type Client } from './helpers.ts';

let s: Awaited<ReturnType<typeof start>>;
let c: Client;
let supplier: number, cat: number, proofId: string;
let today: string;
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  s = await start('stock');
  c = await s.login('admin', 'admin-pass');
  const meta = (await c.get('/meta')).body;
  today = meta.today;
  cat = meta.categories.find((x: any) => x.name === 'Medicines').id;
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
  c.send('/entries', { type: 'issue', date: today, materialId, qty, party: 'OPD', ...extra });
const adjust = (id: number, b: object) => c.send(`/entries/${id}/adjustments`, { reason: 'test', ...b });
const stock = async (id: number) => (await c.get('/stock')).body.find((m: any) => m.id === id);
const entry = async (id: number) => (await c.get(`/entries/${id}`)).body.entry;

test('issues the earliest expiry first, split per batch, at each batch cost', async () => {
  const m = await material({ track_expiry: true });
  await buy(m, '10', '200', { expiry: day(200), batchNo: 'LATE' });
  await buy(m, '10', '100', { expiry: day(20), batchNo: 'SOON' });
  const r = await issue(m, '12');
  assert.equal(r.status, 201);
  const rows = await Promise.all(r.body.entries.map((e: any) => entry(e.id)));
  assert.deepEqual(rows.map((e) => [e.batch_no, e.qty, e.amount]), [['SOON', 10, 10000], ['LATE', 2, 4000]]);
  const st = await stock(m);
  assert.deepEqual([st.on_hand, st.value], [8, 16000]);
});

test('expired stock cannot be issued but can be written off', async () => {
  const m = await material({ track_expiry: true });
  await buy(m, '5', '50', { expiry: day(-1) }, day(-30));
  const r = await issue(m, '1');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Only 0/);
  const [lot] = (await c.get(`/stock/${m}/lots`)).body;
  assert.equal((await c.send('/entries', { type: 'wastage', date: today, lotId: lot.id, qty: '5', note: 'Expired' })).status, 201);
  assert.equal((await stock(m)).on_hand, 0);
});

test('expiry and bill proof are required where configured', async () => {
  const m = await material({ track_expiry: true });
  const body = { type: 'purchase', date: today, supplierId: supplier, lines: [{ materialId: m, qty: '1', amount: '1' }] };
  assert.match((await c.send('/entries', body)).body.error, /bill photo/);
  assert.match((await c.send('/entries', { ...body, proofId })).body.error, /expiry/);
});

test('stock cannot be issued before it was received', async () => {
  const m = await material();
  await buy(m, '5', '50');
  assert.equal((await issue(m, '1', { date: day(-1) })).status, 400);
});

test('purchase reversal and correction change stock, money and dues together', async () => {
  const m = await material();
  const due = async () => (await c.get('/suppliers')).body.find((x: any) => x.id === supplier).due;
  const start = await due();
  const p = await buy(m, '50', '5000');
  const r = await adjust(p, { kind: 'reversal', qty: '5', amount: '500' });
  assert.match(r.body.label, /^#\d+\.1$/);
  let e = await entry(p);
  assert.deepEqual([e.net_qty, e.net_amount, e.qty, e.amount, e.adj_count], [45, 450000, 50, 500000, 1]);
  assert.equal((await stock(m)).on_hand, 45);
  assert.equal((await due()) - start, 450000);
  assert.equal((await adjust(p, { kind: 'correction', amount: '90' })).status, 201);
  e = await entry(p);
  assert.deepEqual([e.net_qty, e.net_amount], [45, 459000]);
  assert.equal((await stock(m)).value, 459000);
});

test('a reversal cannot exceed the net or take back used stock', async () => {
  const m = await material();
  const p = await buy(m, '10', '100');
  await issue(m, '8');
  assert.match((await adjust(p, { kind: 'reversal', qty: '3', amount: '0' })).body.error, /Only 2/);
  assert.match((await adjust(p, { kind: 'reversal', amount: '100.01' })).body.error, /remaining amount/);
  assert.match((await adjust(p, { kind: 'reversal', qty: '11' })).body.error, /remaining quantity/);
  assert.equal((await adjust(p, { kind: 'reversal' })).status, 400);
  assert.equal((await adjust(p, { kind: 'reversal', qty: '1', reason: '  ' })).status, 400);
  assert.equal((await entry(p)).adj_count, 0);
});

test('issue reversal returns stock at its issued cost and ignores a typed amount', async () => {
  const m = await material();
  await buy(m, '3', '100');
  const id = (await issue(m, '3')).body.entries[0].id;
  assert.equal((await adjust(id, { kind: 'reversal', qty: '1', amount: '99' })).status, 201);
  assert.equal((await entry(id)).net_amount, 6667);
  assert.equal((await adjust(id, { kind: 'reversal', qty: '2' })).status, 201);
  const e = await entry(id);
  assert.deepEqual([e.net_qty, e.net_amount], [0, 0]);
  assert.deepEqual([(await stock(m)).on_hand, (await stock(m)).value], [3, 10000]);
  assert.equal((await adjust(id, { kind: 'correction', qty: '4' })).status, 400);
});

test('stock count records only the difference', async () => {
  const m = await material();
  await buy(m, '10', '100');
  const [lot] = (await c.get(`/stock/${m}/lots`)).body;
  const count = (counted: string) => c.send('/entries', { type: 'count', date: today, lotId: lot.id, counted, note: 'Monthly count' });
  const down = (await count('7.5')).body.entries[0].id;
  assert.deepEqual([(await entry(down)).type, (await entry(down)).qty], ['count_out', 2.5]);
  const up = (await count('9')).body.entries[0].id;
  assert.equal((await entry(up)).type, 'count_in');
  assert.equal((await count('9')).status, 400);
  assert.equal((await stock(m)).on_hand, 9);
});

test('parallel issues never oversell; parallel reversals never go below zero', async () => {
  const m = await material();
  const p = await buy(m, '10', '100');
  const issues = await Promise.all(Array.from({ length: 15 }, () => issue(m, '1')));
  assert.equal(issues.filter((r) => r.status === 201).length, 10);
  assert.equal((await stock(m)).on_hand, 0);
  const revs = await Promise.all(Array.from({ length: 8 }, () => adjust(p, { kind: 'reversal', amount: '30' })));
  assert.equal(revs.filter((r) => r.status === 201).length, 3);
  assert.equal((await entry(p)).net_amount, 1000);
});

test('the same form submitted twice is saved once', async () => {
  const m = await material();
  await buy(m, '10', '100');
  const body = { requestId: randomUUID(), type: 'issue', date: today, materialId: m, qty: '2', party: 'Lab' };
  const [a, b] = await Promise.all([c.post('/entries', body), c.post('/entries', body)]);
  assert.deepEqual(a.body, b.body);
  assert.equal((await stock(m)).on_hand, 8);
});

test('a reversal counts on the day it is made, not in the original period', async () => {
  const cats = (await c.get('/meta')).body.categories;
  const rent = cats.find((x: any) => x.name === 'Rent').id;
  const old = day(-400);
  const read = async (date: string) => (await c.get(`/dashboard?period=day&date=${date}`)).body.totals.expense;
  const id = (await c.send('/entries', { type: 'expense', date: old, categoryId: rent, amount: '1000', paymentMode: 'bank' })).body.entries[0].id;
  const beforeToday = await read(today);
  await adjust(id, { kind: 'reversal', amount: '250' });
  assert.equal(await read(old), 100000);
  assert.equal((await read(today)) - beforeToday, -25000);
  assert.equal((await entry(id)).net_amount, 75000);
});

test('the database itself refuses edits and deletes', async () => {
  for (const sql of [
    'UPDATE entries SET amount = 1', 'DELETE FROM entries', 'TRUNCATE entries CASCADE', 'UPDATE adjustments SET amount = 1',
    'DELETE FROM adjustments', "UPDATE lots SET batch_no = 'x'", 'DELETE FROM audit_log',
  ])
    await assert.rejects(s.pool.query(sql), /permanent/, sql);
});

test('batches always equal the sum of the ledger, and numbers have no gaps', async () => {
  const { rows } = await s.pool.query(`
    SELECT l.id FROM lots l JOIN entries e ON e.lot_id = l.id JOIN ledger g ON g.entry_id = e.id
     GROUP BY l.id HAVING l.on_hand <> sum(CASE WHEN g.type IN ('issue','wastage','count_out') THEN -g.qty ELSE g.qty END)`);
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
  await adjust(id, { kind: 'reversal', qty: '2', amount: '20' });
  const at = async (from: number, to: number) => {
    const q = `?from=${day(from)}&to=${day(to)}`;
    const x = (await c.get(`/stock${q}`)).body.find((s: any) => s.id === m);
    const y = (await c.get(`/suppliers${q}`)).body.find((s: any) => s.id === sup);
    return [x.moved_in, x.moved_out, x.on_hand, y.purchased, y.due];
  };
  assert.deepEqual(await at(-30, -10), [14, 0, 9, 4000, 4000]);
  assert.deepEqual(await at(0, 0), [-2, 3, 9, 0, 4000]); // a reversal counts on the day it is made
  assert.equal((await c.get(`/dashboard?period=custom&from=${day(-20)}&to=${day(-20)}`)).body.trend.length, 1);
  assert.match((await c.get(`/export/stock?from=${day(-30)}&to=${day(-10)}`)).body, /In during dates/);
  assert.doesNotMatch((await c.get('/export/stock')).body, /In during dates/);
  assert.ok((await c.get(`/audit?from=${today}&to=${today}`)).body.length > 0);
  assert.equal((await c.get(`/audit?to=${day(-1)}`)).body.length, 0);
  for (const p of ['/stock', '/suppliers', '/audit', '/entries', '/export/ledger', '/dashboard'])
    assert.equal((await c.get(`${p}?period=custom&from=2026-02-02&to=2026-02-01`)).status, 400, p);
  assert.equal((await c.get('/dashboard?period=custom')).status, 400);
});

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PNG, start, type Client } from './helpers.ts';

let s: Awaited<ReturnType<typeof start>>;
const as: Record<string, Client> = {};
let meta: any, material: number, supplier: number;

before(async () => {
  s = await start('access');
  as.admin = await s.login('admin', 'admin-pass');
  await Promise.all(['procurement', 'manager', 'accountant', 'viewer'].map(async (role) => {
    const r = await as.admin.post('/users', { username: role, name: role, role, password: 'password-1' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    as[role] = await s.login(role, 'password-1');
  }));
  meta = (await as.admin.get('/meta')).body;
  material = (await as.admin.post('/materials', { name: 'Paracetamol', category_id: meta.categories.find((c: any) => c.name === 'Medicines').id, unit: 'strip', min_stock: '5' })).body.id;
  supplier = (await as.admin.post('/suppliers', { name: '=HYPERLINK("x"),Co' })).body.id;
});
after(() => s.stop());

const who = async (run: (c: Client) => Promise<{ status: number }>) => {
  const out: string[] = [];
  for (const [role, c] of Object.entries(as)) if ((await run(c)).status !== 403) out.push(role);
  return out.sort();
};

test('each role can only make its own kinds of entry', async () => {
  const rent = meta.categories.find((c: any) => c.name === 'Rent').id;
  const date = meta.today;
  const lines = [{ materialId: material, qty: '5', amount: '10' }];
  const entry = (b: object) => who((c) => c.send('/entries', { date, ...b }));
  assert.deepEqual(await entry({ type: 'opening', lines }), ['admin', 'manager']);
  assert.deepEqual(await entry({ type: 'purchase', supplierId: supplier, lines }), ['admin', 'procurement']);
  assert.deepEqual(await entry({ type: 'issue', materialId: material, qty: '1', party: 'OPD' }), ['admin', 'manager']);
  assert.deepEqual(await entry({ type: 'expense', categoryId: rent, amount: '10', paymentMode: 'cash' }), ['accountant', 'admin']);
  assert.deepEqual(await entry({ type: 'payment', supplierId: supplier, amount: '10', paymentMode: 'upi' }), ['accountant', 'admin']);
});

test('reversals need the same permission as the entry', async () => {
  const pay = (await as.admin.get('/entries?type=payment')).body.items[0].id;
  assert.deepEqual(await who((c) => c.send(`/entries/${pay}/adjustments`, { kind: 'reversal', amount: '1', reason: 'x' })), ['accountant', 'admin']);
});

test('users, categories, audit log and exports are restricted; reading is not', async () => {
  assert.deepEqual(await who((c) => c.get('/users')), ['admin']);
  assert.deepEqual(await who((c) => c.get('/audit')), ['admin']);
  assert.deepEqual(await who((c) => c.post('/categories', { kind: 'expense', name: 'X' })), ['admin']);
  assert.deepEqual(await who((c) => c.get('/export/dues')), ['accountant', 'admin', 'manager']);
  for (const p of ['/dashboard', '/entries', '/stock', '/suppliers', '/meta']) assert.equal((await as.viewer.get(p)).status, 200, p);
});

test('timing is reported, and sign-in is checked only once per request', async () => {
  for (const [path, queries] of [['/stock', 2], ['/meta', 5], ['/dashboard', 9]] as const) {
    const t = (await as.viewer.raw(path)).headers.get('server-timing')!;
    assert.match(t, new RegExp(`^db;dur=[\\d.]+;desc="${queries} queries", app;dur=[\\d.]+$`), path);
  }
});

test('nothing but health and login works signed out', async () => {
  for (const p of ['/dashboard', '/entries', '/stock', '/suppliers', '/meta', '/users', '/audit', '/export/ledger', '/auth/me', '/proofs/x'])
    assert.equal((await fetch(s.base + p)).status, 401, p);
});

test('proofs: real type is checked, viewers cannot upload, others cannot attach mine', async () => {
  assert.equal((await as.viewer.upload(PNG)).status, 403);
  assert.equal((await as.admin.upload(Buffer.from('<script>alert(1)</script>'), 'x.png')).status, 400);
  assert.equal((await as.admin.upload(Buffer.concat([PNG, Buffer.alloc(9_000_000)]))).status, 400);
  const mine = (await as.admin.upload(PNG)).body.id;
  const got = await as.viewer.raw(`/proofs/${mine}`);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
  const rent = meta.categories.find((c: any) => c.name === 'Rent').id;
  const r = await as.accountant.send('/entries', { type: 'expense', date: meta.today, categoryId: rent, amount: '1', paymentMode: 'cash', proofId: mine });
  assert.equal(r.status, 400);
});

test('CSV exports quote cells and defuse formulas', async () => {
  const r = await as.admin.get('/export/dues');
  assert.ok(r.body.includes(`"'=HYPERLINK(""x""),Co"`), r.body);
  assert.equal((await as.admin.get('/export/ledger')).status, 200);
  assert.equal((await as.admin.get('/export/stock')).status, 200);
});

test('bad input is a clear 400', async () => {
  const send = (b: object) => as.admin.send('/entries', { type: 'expense', date: meta.today, categoryId: 9, paymentMode: 'cash', amount: '5', ...b });
  for (const b of [{ amount: '-5' }, { amount: '1.234' }, { amount: '0' }, { date: '2026-02-30' }, { date: '2999-01-01' }, { type: 'nope' }, { categoryId: 1 }, { type: 'expense', categoryId: 999 }]) {
    const r = await send(b);
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.ok(r.body.error);
  }
  assert.equal((await as.admin.post('/suppliers', { name: 'paracetamol' })).status, 201);
  assert.equal((await as.admin.post('/suppliers', { name: 'PARACETAMOL' })).status, 409);
});

test('disabling a user signs them out at once; admins cannot lock themselves out', async () => {
  const users = (await as.admin.get('/users')).body;
  const id = (u: string) => users.find((x: any) => x.username === u).id;
  assert.equal((await as.admin.patch(`/users/${id('viewer')}`, { active: false })).status, 200);
  assert.equal((await as.viewer.get('/stock')).status, 401);
  assert.equal((await as.admin.patch(`/users/${id('admin')}`, { active: false })).status, 400);
});

test('sign-in is blocked after repeated failures', async () => {
  const attempt = () => fetch(`${s.base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"username":"manager","password":"wrong"}' });
  const codes = (await Promise.all(Array.from({ length: 11 }, attempt))).map((r) => r.status);
  assert.ok(codes.includes(429));
});

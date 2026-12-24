import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PNG, start, type Client } from './helpers.ts';

let s: Awaited<ReturnType<typeof start>>;
const as: Record<string, Client> = {};
let meta: any, material: number, supplier: number;

before(async () => {
  s = await start('access');
  as.admin = await s.login('admin', 'admin-pass');
  const people = { purchaser: ['purchase'], user: ['use'], manager: ['purchase', 'use'], accounts: ['lists', 'alerts', 'export'], viewer: [] };
  await Promise.all(Object.entries(people).map(async ([name, permissions]) => {
    const r = await as.admin.post('/users', { username: name, name, permissions, password: 'password-1' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    as[name] = await s.login(name, 'password-1');
  }));
  meta = (await as.admin.get('/meta')).body;
  material = (await as.admin.post('/materials', { name: 'Paracetamol', category_id: meta.categories.find((c: any) => c.name === 'Medicines').id, unit: 'strip', min_stock: '5' })).body.id;
  supplier = (await as.admin.post('/suppliers', { name: '=HYPERLINK("x"),Co' })).body.id;
  const lines = [{ materialId: material, qty: '20', amount: '200' }];
  const bought = await as.admin.send('/entries', { type: 'purchase', date: meta.today, supplierId: supplier, proofId: (await as.admin.upload(PNG)).body.id, lines });
  assert.equal(bought.status, 201, JSON.stringify(bought.body));
});
after(() => s.stop());

const who = async (run: (c: Client) => Promise<{ status: number }>) => {
  const out: string[] = [];
  for (const [role, c] of Object.entries(as)) if ((await run(c)).status !== 403) out.push(role);
  return out.sort();
};

test('each permission allows only its own kinds of entry', async () => {
  const date = meta.today;
  const entry = (b: object) => who((c) => c.send('/entries', { date, ...b }));
  assert.deepEqual(await entry({ type: 'purchase', supplierId: supplier, lines: [{ materialId: material, qty: '5', amount: '10' }] }), ['admin', 'manager', 'purchaser']);
  assert.deepEqual(await entry({ type: 'use', materialId: material, qty: '1', reasonId: meta.reasons[0].id }), ['admin', 'manager', 'user']);
});

test('only whoever added an entry, or an admin, can correct it', async () => {
  const { id, created_by } = (await as.admin.get('/entries?type=use')).body.items[0];
  const author: string[] = [];
  for (const [role, c] of Object.entries(as)) if ((await c.get('/auth/me')).body.user.id === created_by) author.push(role);
  assert.equal(author.length, 1);
  assert.deepEqual(await who((c) => c.send(`/entries/${id}/adjustments`, { qty: '-0.1', reason: 'x' })), [...new Set([...author, 'admin'])].sort());
});

test('whoever adds expenses can see and add to the lists; editing them and alerts need their own tick; only the admin pays', async () => {
  const cat = meta.categories.find((c: any) => c.stocked).id;
  assert.deepEqual(await who((c) => c.post('/categories', { name: 'X' })), ['admin', 'manager', 'purchaser']);
  assert.deepEqual(await who((c) => c.post('/materials', { name: 'Y', category_id: cat, unit: 'box' })), ['admin', 'manager', 'purchaser']);
  assert.deepEqual(await who((c) => c.post('/suppliers', { name: 'Z' })), ['admin', 'manager', 'purchaser']);
  assert.deepEqual(await who((c) => c.post('/reasons', { name: 'W' })), ['admin', 'manager', 'user']);
  assert.deepEqual(await who((c) => c.put(`/categories/${cat}`, { name: 'Medicines' })), ['accounts', 'admin']);
  assert.deepEqual(await who((c) => c.del('/suppliers/999')), ['accounts', 'admin']);
  const bill = (await as.viewer.get('/bills')).body.items[0].id;
  assert.deepEqual(await who((c) => c.post(`/bills/${bill}/paid`, { paidOn: '1999-01-01' })), ['admin']);
  assert.deepEqual(await who((c) => c.del(`/bills/${bill}/paid`)), ['admin']);
  assert.deepEqual(await who((c) => c.get('/suppliers')), ['accounts', 'admin', 'manager', 'purchaser']);
  for (const p of ['/alerts', '/alerts/count', '/export/suppliers']) assert.deepEqual(await who((c) => c.get(p)), ['accounts', 'admin'], p);
});

test('users, audit log and exports are restricted; reading is not', async () => {
  assert.deepEqual(await who((c) => c.get('/users')), ['admin']);
  assert.deepEqual(await who((c) => c.get('/audit')), ['admin']);
  assert.deepEqual(await who((c) => c.get('/export/bills')), ['accounts', 'admin']);
  for (const p of ['/dashboard', '/entries', '/stock', '/bills', '/meta', `/products/${material}`]) assert.equal((await as.viewer.get(p)).status, 200, p);
});

test('timing is reported, and sign-in is checked only once per request', async () => {
  for (const [path, queries] of [['/stock', 2], ['/meta', 7], ['/dashboard', 10]] as const) {
    const t = (await as.viewer.raw(path)).headers.get('server-timing')!;
    assert.match(t, new RegExp(`^db;dur=[\\d.]+;desc="${queries} queries", app;dur=[\\d.]+$`), path);
  }
});

test('nothing but health and login works signed out', async () => {
  for (const p of ['/dashboard', '/entries', '/stock', '/suppliers', '/meta', '/users', '/audit', '/bills', '/alerts', '/products/1', '/export/ledger', '/auth/me', '/proofs/x'])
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
  const r = await as.purchaser.send('/entries', { type: 'purchase', date: meta.today, supplierId: supplier, lines: [{ materialId: material, qty: '1', amount: '1' }], proofId: mine });
  assert.equal(r.status, 400);
});

test('CSV exports quote cells and defuse formulas', async () => {
  const r = await as.admin.get('/export/suppliers');
  assert.ok(r.body.includes(`"'=HYPERLINK(""x""),Co"`), r.body);
  assert.equal((await as.admin.get('/export/ledger')).status, 200);
  assert.equal((await as.admin.get('/export/stock')).status, 200);
  assert.equal((await as.admin.get('/export/bills')).status, 200);
});

test('bad input is a clear 400', async () => {
  const other = (await as.admin.post('/materials', { name: 'Rent', category_id: meta.categories.find((c: any) => !c.stocked).id })).body.id;
  const send = ({ date = meta.today, type = 'purchase', ...l }: any) => as.admin.send('/entries', { type, date, lines: [{ materialId: other, amount: '5', ...l }] });
  assert.equal((await send({})).status, 201);
  for (const b of [{ amount: '-5' }, { amount: '1.234' }, { amount: '0' }, { date: '2026-02-30' }, { date: '2999-01-01' }, { type: 'expense' }, { type: 'payment' }, { materialId: 999 }, { materialId: null }]) {
    const r = await send(b);
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.ok(r.body.error);
  }
  assert.equal((await as.admin.post('/suppliers', { name: 'paracetamol' })).status, 201);
  assert.equal((await as.admin.post('/suppliers', { name: 'PARACETAMOL' })).status, 409);
});

test('the ticks decide the role; all of them give Admin*, and only a marked admin is an admin', async () => {
  const users = async () => Object.fromEntries((await as.admin.get('/users')).body.map((u: any) => [u.username, u]));
  const roles = Object.fromEntries(Object.entries(await users()).map(([k, u]: any) => [k, u.role]));
  assert.deepEqual(roles, { admin: 'Admin', purchaser: 'Purchaser', user: 'Staff', manager: 'Storekeeper', accounts: 'Manager', viewer: 'Read only' });
  const path = `/users/${(await users()).manager.id}`;
  const all = ['purchase', 'use', 'lists', 'alerts', 'export'];
  await as.admin.patch(path, { permissions: all.slice(0, 4) });
  assert.deepEqual([(await as.manager.get('/auth/me')).body.user.role, (await as.manager.get('/users')).status], ['Manager', 403]);
  await as.admin.patch(path, { permissions: all });
  assert.deepEqual([(await as.manager.get('/auth/me')).body.user.role, (await as.manager.get('/users')).status], ['Admin*', 403]);
  assert.equal((await as.admin.patch(path, { permissions: ['admin'] })).status, 400);
  await as.admin.patch(path, { permissions: ['purchase', 'use'] });

  // Marked when added: every permission, which can't be changed afterwards.
  const second = await as.admin.post('/users', { username: 'second', name: 'Second', is_admin: true, permissions: [], password: 'password-1' });
  assert.equal(second.status, 201);
  const boss = await s.login('second', 'password-1');
  const me = (await boss.get('/auth/me')).body;
  assert.deepEqual([me.user.role, me.user.permissions, me.can.admin], ['Admin', all, true]);
  for (const c of [as.admin, boss]) assert.match((await c.patch(`/users/${second.body.id}`, { permissions: ['use'] })).body.error, /can't be changed/);
  assert.equal((await as.admin.patch(`/users/${second.body.id}`, { name: 'Second Admin' })).status, 200);
  // An existing user can't be turned into an admin.
  await as.admin.patch(path, { is_admin: true, name: 'manager' });
  assert.equal((await users()).manager.is_admin, false);
  assert.equal((await as.manager.post('/users', { username: 'third', name: 'T', is_admin: true, password: 'password-1' })).status, 403);
  await as.admin.patch(`/users/${second.body.id}`, { active: false });
});

test('only the admin names the hospital, and everyone sees it', async () => {
  assert.deepEqual(await who((c) => c.put('/auth/hospital', { name: 'ABC Hospital' })), ['admin']);
  assert.equal((await as.viewer.get('/auth/me')).body.hospital, 'ABC Hospital');
});

test('disabling a user signs them out at once; admins cannot lock themselves out; ticks apply at once', async () => {
  const users = (await as.admin.get('/users')).body;
  const id = (u: string) => users.find((x: any) => x.username === u).id;
  assert.equal((await as.viewer.get('/alerts')).status, 403);
  await as.admin.patch(`/users/${id('viewer')}`, { permissions: ['alerts'] });
  assert.equal((await as.viewer.get('/alerts')).status, 200);
  assert.equal((await as.admin.patch(`/users/${id('admin')}`, { permissions: ['use'] })).status, 400);
  assert.equal((await as.admin.patch(`/users/${id('viewer')}`, { active: false })).status, 200);
  assert.equal((await as.viewer.get('/stock')).status, 401);
  assert.equal((await as.admin.patch(`/users/${id('admin')}`, { active: false })).status, 400);
});

test('sign-in is blocked after repeated failures', async () => {
  const attempt = () => fetch(`${s.base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"username":"manager","password":"wrong"}' });
  const codes = (await Promise.all(Array.from({ length: 11 }, attempt))).map((r) => r.status);
  assert.ok(codes.includes(429));
});

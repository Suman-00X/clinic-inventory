// Fills a separate *_demo database with sample data. Real data is never touched.
import { config } from '../src/config.ts';
import { login } from '../test/helpers.ts';
import type { AddressInfo } from 'node:net';

if (!new URL(config.databaseUrl).pathname.endsWith('_demo')) {
  console.error('Entries are permanent, so sample data only goes into a database whose name ends in "_demo".');
  process.exit(1);
}
config.admin.password ||= 'demo-admin';
const { app } = await import('../src/app.ts');
const { migrate, pool } = await import('../src/db.ts');
const { ensureAdmin } = await import('../src/auth.ts');
await migrate();
if ((await pool.query('SELECT 1 FROM entries LIMIT 1')).rowCount) {
  console.log('The demo database already has data');
  process.exit(0);
}
config.admin.username = 'admin';
config.admin.password = 'demo-admin';
await ensureAdmin();
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
const c = await login(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, 'admin', 'demo-admin');
const ok = async (p: ReturnType<typeof c.post>) => {
  const r = await p;
  if (r.status >= 400) throw new Error(JSON.stringify(r.body));
  return r.body;
};

for (const [username, name, permissions] of [
  ['purchaser', 'Purchaser', ['purchase']], ['user', 'Store user', ['use']], ['manager', 'Manager', ['purchase', 'use']], ['viewer', 'Read-only user', []],
] as const) await ok(c.post('/users', { username, name, permissions, password: 'demo-pass' }));

const meta = await ok(c.get('/meta'));
const reason = (name: string) => meta.reasons.find((x: any) => x.name === name).id;
const cat = (starts: string) => meta.categories.find((x: any) => x.name.startsWith(starts)).id;
const day = (n: number) => new Date(Date.parse(meta.today) - n * 86_400_000).toISOString().slice(0, 10);
const suppliers = [];
for (const name of ['Sri Balaji Pharma', 'MediCare Distributors', 'Apex Surgicals']) suppliers.push((await ok(c.post('/suppliers', { name, phone: '9000000000' }))).id);

// name, category, unit, low-stock level, expiry?, price, bought per month, supplier
const items = [
  ['Paracetamol 500mg', 'Medicines', 'strip', 40, true, 18, 120, 0], ['Amoxicillin 250mg', 'Medicines', 'strip', 30, true, 62, 60, 0],
  ['ORS sachets', 'Medicines', 'sachet', 50, true, 21, 80, 0], ['Tetanus vaccine', 'Injections', 'vial', 15, true, 95, 30, 1],
  ['Nitrile gloves (M)', 'Consumables', 'box', 10, false, 420, 14, 2], ['Syringe 5ml', 'Consumables', 'piece', 100, true, 6.5, 400, 2],
  ['Gauze roll', 'Surgical', 'roll', 20, false, 48, 45, 2], ['Glucose test strips', 'Lab', 'box', 5, true, 780, 6, 1],
  ['Surface disinfectant 5L', 'Cleaning', 'can', 3, false, 640, 4, 2], ['A4 paper', 'Office', 'ream', 4, false, 290, 6, 1],
] as const;
const ids: number[] = [];
for (const [name, category, unit, min, track] of items)
  ids.push((await ok(c.post('/materials', { name, category_id: cat(category), unit, min_stock: String(min), track_expiry: track }))).id);

const wobble = (i: number, m: number) => 0.8 + (((i * 7 + m * 13) % 10) / 10) * 0.4;
const photo = await c.upload(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
for (let m = 14; m >= 0; m--) {
  const start = m * 30 + 6;
  for (const s of [0, 1, 2]) {
    const lines = items.flatMap((it, i) => {
      if (it[7] !== s) return [];
      const qty = Math.round(it[6] * wobble(i, m));
      const amount = Math.round(qty * it[5] * (1 + (14 - m) * 0.006));
      const expiry = day(start - (m === 1 && i % 3 === 0 ? 85 : 400 + i * 20));
      return [{ materialId: ids[i], qty: String(qty), amount: String(amount), batchNo: `B${14 - m}${i}7`, expiry: it[4] ? expiry : null }];
    });
    await ok(c.send('/entries', { type: 'purchase', date: day(start), supplierId: suppliers[s], reference: `INV-${1000 + (14 - m) * 3 + s}`, proofId: photo.body.id, lines }));
  }
  for (const [i, it] of items.entries())
    for (const [k, party] of ['OPD', 'Ward', 'Lab'].entries())
      await ok(c.send('/entries', { type: 'use', reasonId: reason('Used'), date: day(Math.max(start - 2 - k * 2, 0)), materialId: ids[i], qty: String(Math.max(1, Math.floor((it[6] * 0.77 * wobble(i, m)) / 3))), party }));
  for (const [name, item, amount] of [['Rent', 'Clinic rent', 25000], ['Electricity', 'Electricity bill', 5200 + ((m * 731) % 2400)], ['Biomedical', 'Waste collection', 3500], ['Internet', 'Internet plan', 1499]] as const)
    await ok(c.send('/entries', { type: 'purchase', date: day(start), lines: [{ categoryId: cat(name), item, amount: String(amount) }] }));
}
const newest = (await ok(c.get(`/entries?type=purchase&material=${ids[4]}`))).items[0].id;
await ok(c.send(`/entries/${newest}/adjustments`, { kind: 'reversal', qty: '2', amount: '840', reason: 'Returned 2 damaged boxes' }));
await ok(c.send(`/entries/${newest}/adjustments`, { kind: 'correction', amount: '150', reason: 'Delivery charge missed' }));
await ok(c.send('/entries', { type: 'use', reasonId: reason('Wastage'), date: meta.today, materialId: ids[1], qty: '3', note: 'Strips damaged by water' }));
// Everything but the newest month is paid.
for (let more = true; more; ) {
  const { items } = await ok(c.get(`/bills?status=unpaid&to=${day(20)}`));
  for (const b of items) await ok(c.post(`/bills/${b.id}/paid`, { paidOn: new Date(Date.parse(b.bill_date) + 5 * 86_400_000).toISOString().slice(0, 10), mode: 'bank' }));
  more = items.length === 40;
}
// Leave two items low.
for (const i of [7, 9]) {
  const s = (await ok(c.get('/stock'))).find((x: any) => x.id === ids[i]);
  await ok(c.send('/entries', { type: 'use', reasonId: reason('Used'), date: meta.today, materialId: ids[i], qty: String(s.on_hand - s.expired - 2), party: 'OPD' }));
}
console.log('Demo data ready. Sign in as admin / demo-admin, or as purchaser, user, manager or viewer / demo-pass.');
process.exit(0);

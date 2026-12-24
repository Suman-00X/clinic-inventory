import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import pg from 'pg';

// Runs the redesign over data made by the first version, as it happens on an existing database.
const url = 'postgres://localhost:5432/';
const NAME = 'clinic_inventory_test_migration';
const db = new pg.Client(url + NAME);
const sql = (name: string) => readFile(new URL(`../src/migrations/${name}`, import.meta.url), 'utf8');

before(async () => {
  const admin = new pg.Client(`${url}postgres`);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${NAME}`);
  await admin.end();
  await db.connect();
});
after(() => db.end());

test('old purchases, expenses, payments and stock entries become bills and uses, with the same dues', async () => {
  await db.query(await sql('001_init.sql'));
  await db.query(`
    INSERT INTO users (username, name, role, password_hash) VALUES ('a', 'A', 'admin', 'x');
    INSERT INTO suppliers (name) VALUES ('Owed'), ('Advance');
    INSERT INTO categories (kind, name) VALUES ('expense', 'Medicines');
    INSERT INTO materials (name, category_id, unit) VALUES ('Gauze', 1, 'roll');`);
  let serial = 0;
  const add = (type: string, date: string, amount: number, o: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = { serial: ++serial, group_id: `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`, type, entry_date: date, amount, net_amount: amount, created_by: 1, category_id: type === 'payment' ? null : 1, ...o };
    if (row.qty) row.net_qty = row.qty;
    const k = Object.keys(row);
    return db.query(`INSERT INTO entries (${k}) VALUES (${k.map((_, i) => `$${i + 1}`)})`, Object.values(row));
  };
  const stock = { material_id: 1, qty: 5 };
  await add('purchase', '2026-01-01', 1000, { ...stock, supplier_id: 1 });
  await add('purchase', '2026-01-10', 2000, { ...stock, supplier_id: 1 });
  await add('purchase', '2026-01-20', 4000, { ...stock, supplier_id: 1 });
  await add('payment', '2026-01-12', 1000, { supplier_id: 1, payment_mode: 'upi', reference: 'R1' });
  await add('payment', '2026-01-25', 2500, { supplier_id: 1, payment_mode: 'bank' });
  await add('purchase', '2026-01-02', 300, { ...stock, supplier_id: 2 });
  await add('payment', '2026-01-03', 900, { supplier_id: 2, payment_mode: 'cash' });
  await add('expense', '2026-01-05', 700, { category_id: 9, payment_mode: 'cash' });
  for (const t of ['issue', 'wastage', 'count_out', 'count_in', 'opening']) await add(t, '2026-01-06', 10, stock);
  await db.query('BEGIN');
  await db.query(await sql('002_add_use_and_bills.sql'));
  await db.query('COMMIT');

  const bills = (await db.query(`SELECT serial, amount::int, paid_amount::int, due::int, paid_on::text, paid_mode, paid_note FROM bill_totals ORDER BY serial`)).rows.map((r) => [Number(r.serial), ...Object.values(r).slice(1)]);
  assert.deepEqual(bills, [
    [1, 1000, 1000, 0, '2026-01-12', 'upi', 'R1'],
    [2, 2000, 2000, 0, '2026-01-25', 'bank', ''],
    [3, 4000, 500, 3500, '2026-01-25', 'bank', ''], // part paid
    [6, 300, 300, 0, '2026-01-03', 'cash', ''],
    [8, 700, 700, 0, '2026-01-05', 'cash', null],
  ]);
  const uses = await db.query(`SELECT r.name FROM entries e JOIN use_reasons r ON r.id = e.reason_id WHERE type = 'use' ORDER BY serial`);
  assert.deepEqual(uses.rows.map((r) => r.name), ['Used', 'Wastage', 'Stock count shortage']);
  assert.equal((await db.query(`SELECT 1 FROM categories WHERE name = 'Medicines (not in inventory)' AND NOT stocked`)).rowCount, 1);
  await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('m', 'M', 'manager', 'x'), ('v', 'V', 'viewer', 'x')`);
  await db.query(await sql('003_permissions.sql'));
  assert.deepEqual((await db.query('SELECT permissions FROM users ORDER BY id')).rows.map((r) => r.permissions), [['admin'], ['purchase', 'use', 'export'], []]);
  await db.query(`UPDATE users SET permissions = '{lists}' WHERE username = 'v'`);
  const spent = `SELECT sum(net_amount)::int AS n, count(*)::int AS c FROM entries`;
  const before = (await db.query(spent)).rows;
  await db.query('BEGIN');
  await db.query(await sql('004_fewer_categories_and_alerts.sql'));
  await db.query('COMMIT');
  assert.deepEqual((await db.query(spent)).rows, before);
  assert.deepEqual((await db.query('SELECT name FROM categories ORDER BY stocked DESC, name')).rows.map((r) => r.name),
    ['Consumables', 'Medicines', 'Office & equipment', 'Medicines (not in inventory)', 'Other expenses', 'Rent & bills', 'Repairs']);
  const rent = (await db.query('SELECT c.name, e.item FROM entries e JOIN categories c ON c.id = e.category_id WHERE serial = 8')).rows;
  assert.deepEqual(rent, [{ name: 'Rent & bills', item: 'Rent' }]);
  assert.deepEqual((await db.query(`SELECT permissions FROM users WHERE username = 'v'`)).rows[0].permissions, ['view', 'edit']);
  await db.query(`INSERT INTO users (username, name, permissions, password_hash) VALUES ('n', 'N', '{purchase,use,pay,edit,alerts,export}', 'x')`);
  await db.query('BEGIN');
  await db.query(await sql('005_simpler_permissions_and_expense_items.sql'));
  await db.query('COMMIT');
  assert.deepEqual((await db.query(spent)).rows, before);
  // Nobody but the admin ends up with all five.
  assert.deepEqual((await db.query('SELECT permissions FROM users ORDER BY id')).rows.map((r) => r.permissions),
    [['purchase', 'use', 'lists', 'alerts', 'export'], ['purchase', 'use', 'export'], ['lists'], ['purchase', 'use', 'alerts', 'export']]);
  assert.deepEqual((await db.query('SELECT m.name, m.unit, e.qty FROM entries e JOIN materials m ON m.id = e.material_id WHERE serial = 8')).rows, [{ name: 'Rent', unit: null, qty: null }]);
  assert.equal((await db.query(`SELECT 1 FROM entries WHERE type = 'purchase' AND material_id IS NULL`)).rowCount, 0);
  const bill = `SELECT id::text, amount, due FROM bill_totals ORDER BY 1`;
  const owed = (await db.query(bill)).rows;
  await db.query('BEGIN');
  await db.query(await sql('006_normalize_and_index.sql'));
  await db.query('COMMIT');
  assert.deepEqual([(await db.query(spent)).rows, (await db.query(bill)).rows], [before, owed]);
  assert.equal((await db.query(`SELECT 1 FROM entries WHERE (bill_id IS NOT NULL) <> (type = 'purchase')`)).rowCount, 0);
  await assert.rejects(db.query(`INSERT INTO entries (serial, group_id, type, entry_date, material_id, amount, net_amount, created_by) VALUES (999, gen_random_uuid(), 'purchase', '2026-01-01', 1, 1, 1, 1)`), /foreign key/);
  await db.query('UPDATE entries SET net_amount = net_amount'); // allowed columns still work
  const lines = `SELECT entry_id, seq, day, qty, amount FROM ledger ORDER BY 1, 2`;
  const signed = (await db.query(lines)).rows;
  await db.query('BEGIN');
  await db.query(await sql('009_one_kind_of_correction.sql'));
  await db.query('COMMIT');
  assert.deepEqual([(await db.query(lines)).rows, (await db.query(bill)).rows], [signed, owed]);
  assert.equal((await db.query(`SELECT 1 FROM information_schema.columns WHERE column_name IN ('batch_no', 'party', 'reference', 'kind') AND table_schema = 'public'`)).rowCount, 0);
  await db.query(await sql('008_admin_mark.sql'));
  assert.equal((await db.query(`SELECT 1 FROM users WHERE is_admin <> (cardinality(permissions) = 5)`)).rowCount, 0);
  assert.ok((await db.query('SELECT 1 FROM users WHERE is_admin')).rowCount);
  await assert.rejects(db.query('UPDATE entries SET amount = 1'), /permanent/);
});

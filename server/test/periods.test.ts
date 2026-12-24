import assert from 'node:assert/strict';
import { test } from 'node:test';
import { periodRange, previousRange } from '../src/periods.ts';

const r = (p: any, d: string, o = 0) => { const x = periodRange(p, d, o); return [x.from, x.to, x.label]; };

test('periods follow the April–March financial year', () => {
  assert.deepEqual(r('month', '2028-02-10'), ['2028-02-01', '2028-02-29', 'Feb 2028']);
  assert.deepEqual(r('month', '2026-01-31', -1), ['2025-12-01', '2025-12-31', 'Dec 2025']);
  assert.deepEqual(r('quarter', '2026-12-24'), ['2026-10-01', '2026-12-31', 'Q3 FY 2026-27']);
  assert.deepEqual(r('quarter', '2027-02-01'), ['2027-01-01', '2027-03-31', 'Q4 FY 2026-27']);
  assert.deepEqual(r('quarter', '2026-04-01', -1), ['2026-01-01', '2026-03-31', 'Q4 FY 2025-26']);
  assert.deepEqual(r('year', '2026-03-31'), ['2025-04-01', '2026-03-31', 'FY 2025-26']);
  assert.deepEqual(r('year', '2026-04-01'), ['2026-04-01', '2027-03-31', 'FY 2026-27']);
  assert.deepEqual(r('day', '2026-01-01', -1).slice(0, 2), ['2025-12-31', '2025-12-31']);
});

test('a running period is compared with the same number of days before it', () => {
  const p = previousRange('month', '2026-12-10', '2026-12-10');
  assert.deepEqual([p.from, p.to, p.partial], ['2026-11-01', '2026-11-10', true]);
  assert.equal(previousRange('month', '2026-03-30', '2026-03-30').to, '2026-02-28');
  assert.equal(previousRange('month', '2026-11-10', '2026-12-10').partial, false);
});

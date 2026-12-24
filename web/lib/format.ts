/** What an entry is: added, or the reason it was taken out. */
export const kindOf = (e: any): string => (e.type === 'purchase' ? (e.qty !== null ? 'Purchased' : 'Expense') : e.type === 'use' ? e.reason : e.type === 'opening' ? 'Opening stock' : 'Count surplus');
export const nameOf = (e: any): string => e.material ?? e.item ?? e.category;
/** Only what was bought has a price. */
export const isPriced = (e: any) => e.type === 'purchase' || e.type === 'opening';
export const MODES = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', card: 'Card', cheque: 'Cheque' } as const;
/** Key, column title and explanation of each box. All five without being marked as admin is 'Admin*'. */
export const PERMISSIONS: [string, string, string][] = [
  ['purchase', 'Add expense', 'Add bills. Also see the Products and Suppliers lists, and add categories, products and suppliers to them.'],
  ['use', 'Take out', 'Take products out of the inventory.'],
  ['lists', 'Edit lists', 'Change or delete categories, products and suppliers.'],
  ['alerts', 'Alerts', 'Get alerts about price changes and corrections.'],
  ['export', 'Download CSV', 'Download lists as files that open in Excel.'],
];
/** What the audit log records, in plain words. */
export const ACTIONS: Record<string, string> = {
  login: 'Signed in', 'password.change': 'Changed own password', 'user.create': 'Added a user', 'user.update': 'Changed a user',
  'entry.create': 'Added a transaction', 'entry.correction': 'Corrected a transaction',
  'settings.update': 'Changed the organisation name',
  'bill.paid': 'Marked a bill as paid back', 'bill.unpaid': 'Marked a bill as not paid back',
  'categories.create': 'Added a category', 'categories.update': 'Changed a category', 'categories.delete': 'Deleted a category',
  'materials.create': 'Added a product', 'materials.update': 'Changed a product', 'materials.delete': 'Deleted a product',
  'suppliers.create': 'Added a supplier', 'suppliers.update': 'Changed a supplier', 'suppliers.delete': 'Deleted a supplier',
  'use_reasons.create': 'Added a take-out reason', 'use_reasons.update': 'Changed a take-out reason', 'use_reasons.delete': 'Deleted a take-out reason',
};

export const money = (paise: number) =>
  `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const whole = (paise: number) => money(Math.round(paise / 100) * 100);
/** Short axis labels: ₹50K, ₹1.2L, ₹3Cr. */
export const compact = (paise: number) => {
  const r = paise / 100;
  const f = (n: number, s: string) => `₹${Number(n.toFixed(1))}${s}`;
  return r >= 1e7 ? f(r / 1e7, 'Cr') : r >= 1e5 ? f(r / 1e5, 'L') : r >= 1e4 ? f(r / 1e3, 'K') : `₹${r.toLocaleString('en-IN')}`;
};
/** For columns: always two decimals, so the digits line up. */
export const cash = (paise: number) => `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const num = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
export const day = (s: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(s));
export const dateTime = (s: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(s));
/** Typed rupees to paise, or null if not a valid amount. */
export const toPaise = (s: string) => (/^\d{1,10}(\.\d{1,2})?$/.test(s.trim()) ? Math.round(Number(s) * 100) : null);
export const toQty = (s: string) => (/^\d{1,9}(\.\d{1,3})?$/.test(s.trim()) ? Number(s) : null);
/** A UUID that also works on plain-http addresses, where crypto.randomUUID is missing. */
export const uuid = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
};

/** What an entry is: added, or the reason it was taken out. */
export const kindOf = (e: any): string => (e.type === 'purchase' ? 'Added' : e.type === 'use' ? e.reason : e.type === 'opening' ? 'Opening stock' : 'Count surplus');
export const nameOf = (e: any): string => e.material ?? e.item ?? e.category;
/** Only what was bought has a price. */
export const isPriced = (e: any) => e.type === 'purchase' || e.type === 'opening';
export const MODES = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', card: 'Card', cheque: 'Cheque' } as const;
export const PERMISSIONS: [string, string, string][] = [
  ['admin', 'Admin', 'Everything, including users and the audit log'],
  ['purchase', 'Add', 'Add products and other costs, with new categories, products and suppliers'],
  ['use', 'Use', 'Take products out: used, wastage and other reasons'],
  ['pay', 'Pay bills', 'Mark bills as paid'],
  ['lists', 'Lists', 'See and edit the Products and Suppliers tabs'],
  ['alerts', 'Price alerts', 'See the Price alerts tab'],
  ['export', 'Export', 'Download CSV files'],
];
export const accessLabel = (p: string[]) =>
  p.includes('admin') ? 'Admin' : p.includes('purchase') && p.includes('use') ? 'Manager' : p.includes('purchase') ? 'Can add' : p.includes('use') ? 'Can use' : p.length ? 'Custom' : 'Read only';

export const money = (paise: number) =>
  `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const whole = (paise: number) => money(Math.round(paise / 100) * 100);
/** Short axis labels: ₹50K, ₹1.2L, ₹3Cr. */
export const compact = (paise: number) => {
  const r = paise / 100;
  const f = (n: number, s: string) => `₹${Number(n.toFixed(1))}${s}`;
  return r >= 1e7 ? f(r / 1e7, 'Cr') : r >= 1e5 ? f(r / 1e5, 'L') : r >= 1e4 ? f(r / 1e3, 'K') : `₹${r.toLocaleString('en-IN')}`;
};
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

import { z } from 'zod';
import { config } from './config.ts';
import { one, type Db } from './db.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date());

export const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;

/**
 * What each filter can still offer: the values found in rows that match all the *other* chosen filters.
 * `dims` gives a row's values for each filter; `chosen` is what is selected now.
 */
export function facets<K extends string>(rows: Record<string, any>[], dims: Record<K, (r: Record<string, any>) => unknown[]>, chosen: Record<string, unknown>) {
  const keys = Object.keys(dims) as K[];
  const values = rows.map((r) => Object.fromEntries(keys.map((k) => [k, dims[k](r).filter((v) => v !== null && v !== undefined).map(String)])) as Record<K, string[]>);
  const picked = keys.filter((k) => chosen[k] !== undefined);
  const fits = (r: Record<K, string[]>, k: K) => r[k].includes(String(chosen[k]));
  return Object.fromEntries(keys.map((k) => [k, [...new Set(values.filter((r) => picked.every((p) => p === k || fits(r, p))).flatMap((r) => r[k]))]])) as Record<K, string[]>;
}

/* ---- request fields ---- */
const isDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date').refine(isDate, 'Enter a valid date');
export const zPastDate = zDate.refine((s) => s <= today(), "The date can't be in the future");
/** Optional from/to dates, in the right order. */
export const zRange = z.object({ from: zDate.optional(), to: zDate.optional() });
export const inOrder = (r: { from?: string; to?: string }) => !r.from || !r.to || r.from <= r.to;
export const ORDER_ERROR = 'The From date must be on or before the To date';
export const parseRange = (query: unknown) => zRange.refine(inOrder, ORDER_ERROR).parse(query);
export type DateRange = z.infer<typeof zRange>;
export const zId = z.coerce.number().int().positive();
/** Rupees typed by the user ("1250.50") to paise. */
export const zMoney = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter a valid amount')
  .transform((s) => Math.round(Number(s) * 100));
export const zQty = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, 'Enter a valid quantity (up to 3 decimals)')
  .transform(Number);
/** The same, but may go down: "-5". */
export const zChange = <T extends z.ZodType<number, string>>(of: T) =>
  z.string().trim().default('0').transform((s, ctx) => {
    const r = of.safeParse(s.replace(/^-/, ''));
    if (r.success) return s.startsWith('-') && r.data ? -r.data : r.data;
    ctx.addIssue({ code: 'custom', message: r.error.issues[0].message });
    return z.NEVER;
  });
export const zText = (max: number) =>
  z.string().trim().max(max).nullish().transform((s) => s || null);
/** A "contains" pattern in which the typed text means only itself. */
export const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
export const zName = (max = 120) => z.string().trim().min(1, 'A name is required').max(max);

export const audit = (db: Db, userId: number | null, action: string, detail: object = {}) =>
  db.query('INSERT INTO audit_log (user_id, action, detail) VALUES ($1, $2, $3)', [userId, action, JSON.stringify(detail)]);

/** Runs fn once per request id; a repeat gets the first response back. */
export async function once<T>(db: Db, requestId: string, userId: number, fn: () => Promise<T>): Promise<T> {
  const fresh = await one(db, 'INSERT INTO requests (id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [
    requestId,
    userId,
  ]);
  if (!fresh) {
    const prev = await one(db, 'SELECT response FROM requests WHERE id = $1 AND user_id = $2', [requestId, userId]);
    if (!prev) throw new HttpError(409, 'This request was already used');
    return prev.response;
  }
  const result = await fn();
  await db.query('UPDATE requests SET response = $2 WHERE id = $1', [requestId, JSON.stringify(result)]);
  return result;
}

export const PAGE = 20;
export const zPage = z.coerce.number().int().min(1).max(1_000_000).default(1);
export const zDir = z.enum(['asc', 'desc']).default('desc');
/** LIMIT and OFFSET for one page. */
export const pageOf = (page: number, size = PAGE) => `LIMIT ${size} OFFSET ${(page - 1) * size}`;
/** ORDER BY for a chosen column. The expressions come from our own list, never from the request. Blanks go last. */
export const orderBy = (exprs: string[], dir: 'asc' | 'desc', newest: string[]) =>
  `ORDER BY ${[...exprs.map((e) => `${e} ${dir} NULLS LAST`), ...newest.map((e) => `${e} DESC`)].join(', ')}`;

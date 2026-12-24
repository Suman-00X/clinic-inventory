import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';

type Stats = { queries: number; dbMs: number; active: number; since: number };
const store = new AsyncLocalStorage<Stats>();

/** Counts time spent waiting for the database. Parallel queries count once, so db never exceeds total. */
export async function timed<T>(run: () => Promise<T>, isQuery = true): Promise<T> {
  const s = store.getStore();
  if (!s) return run();
  if (isQuery) s.queries++;
  if (s.active++ === 0) s.since = performance.now();
  try {
    return await run();
  } finally {
    if (--s.active === 0) s.dbMs += performance.now() - s.since;
  }
}

/** Logs one line per request, and sends the same numbers to the browser (Network tab → Timing). */
export const requestTiming: RequestHandler = (req, res, next) => {
  const start = performance.now();
  const s: Stats = { queries: 0, dbMs: 0, active: 0, since: 0 };
  const path = req.originalUrl.split('?')[0]; // search text stays out of the logs
  const writeHead = res.writeHead;
  res.writeHead = function (this: typeof res, ...args: any[]) {
    const total = performance.now() - start;
    res.setHeader('Server-Timing', `db;dur=${s.dbMs.toFixed(1)};desc="${s.queries} queries", app;dur=${(total - s.dbMs).toFixed(1)}`);
    return (writeHead as any).apply(this, args);
  } as typeof res.writeHead;
  res.on('finish', () => {
    if (path === '/api/health') return;
    const total = performance.now() - start;
    console.log(
      `[api] ${req.method} ${path} ${res.statusCode} total=${Math.round(total)}ms db=${Math.round(s.dbMs)}ms app=${Math.round(total - s.dbMs)}ms queries=${s.queries}${total > 500 ? ' SLOW' : ''}`,
    );
  });
  store.run(s, next);
};

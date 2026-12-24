import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.ts';
import { timed } from './timing.ts';

// Dates stay 'YYYY-MM-DD' strings; bigint and numeric become numbers (values are far below 2^53).
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

/** Logs how long each new connection takes: it needs several round trips, so it is slow when the database is far away. */
class LoggedClient extends pg.Client {
  connect(): Promise<any>;
  connect(callback: (err: Error) => void): void;
  connect(callback?: (err: Error) => void): any {
    const start = performance.now();
    const done = () => console.log(`[db] new connection ${Math.round(performance.now() - start)}ms`);
    if (!callback) return super.connect().then((r) => (done(), r));
    super.connect((err: Error) => {
      if (!err) done();
      callback(err);
    });
  }
}

// Idle connections are kept for 4 minutes, just under Neon's 5-minute sleep, so most requests can reuse one.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl, max: 10, idleTimeoutMillis: 240_000, keepAlive: true, Client: LoggedClient,
});
const poolQuery = pool.query.bind(pool) as (...args: any[]) => Promise<any>;
pool.query = ((...args: any[]) => timed(() => poolQuery(...args))) as typeof pool.query;
pool.on('error', (err) => console.error('Idle database connection failed:', err.message));

export type Db = Pick<pg.PoolClient, 'query'>;
type Row = Record<string, any>;

export async function many(db: Db, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await db.query(sql, params)).rows;
}
export async function one(db: Db, sql: string, params: unknown[] = []): Promise<Row | undefined> {
  return (await db.query(sql, params)).rows[0];
}

export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await timed(() => pool.connect(), false);
  const query = client.query.bind(client) as (...args: any[]) => Promise<any>;
  const db = { query: (...args: any[]) => timed(() => query(...args)) } as Db;
  let broken: Error | undefined;
  try {
    await db.query('BEGIN');
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => (broken = e));
    throw err;
  } finally {
    client.release(broken);
  }
}

/** The network delay to the database. Under 5 ms means same region; over 50 ms means they are far apart. */
export async function logDatabaseDelay() {
  const times: number[] = [];
  for (let i = 0; i < 4; i++) {
    const start = performance.now();
    await pool.query('SELECT 1');
    times.push(performance.now() - start);
  }
  const ms = Math.min(...times);
  console.log(`[db] round trip ${ms.toFixed(1)}ms${ms > 50 ? ' - SLOW: the API and database look far apart; put them in the same region' : ''}`);
}

export async function migrate() {
  await tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(724001)');
    await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    const done = new Set((await many(db, 'SELECT name FROM migrations')).map((r) => r.name));
    const dir = new URL('./migrations/', import.meta.url);
    for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      await db.query(await readFile(new URL(name, dir), 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
      console.log(`Applied migration ${name}`);
    }
  });
}

import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.ts';

// Dates stay 'YYYY-MM-DD' strings; bigint and numeric become numbers (values are far below 2^53).
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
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
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => (broken = e));
    throw err;
  } finally {
    client.release(broken);
  }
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

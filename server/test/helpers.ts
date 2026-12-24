import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';

/** Starts the API on its own freshly made test database. */
export async function start(suffix: string) {
  const name = `clinic_inventory_test_${suffix}`;
  const admin = new pg.Client({ connectionString: 'postgres://localhost:5432/postgres' });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  // Set before the app loads, so a developer's .env never applies here.
  Object.assign(process.env, {
    DATABASE_URL: `postgres://localhost:5432/${name}`,
    ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-pass', CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
  });
  const { app } = await import('../src/app.ts');
  const { migrate, pool } = await import('../src/db.ts');
  const { ensureAdmin } = await import('../src/auth.ts');
  await migrate();
  await ensureAdmin();
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  return { base, pool, login: (u: string, p: string) => login(base, u, p), stop: async () => { server.close(); server.closeAllConnections(); await pool.end(); } };
}

export type Client = Awaited<ReturnType<typeof login>>;
export async function login(base: string, username: string, password: string) {
  const r = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  });
  if (!r.ok) throw new Error(`login failed: ${r.status}`);
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text } as { status: number; body: any };
  };
  return {
    get: (p: string) => call('GET', p),
    post: (p: string, b: object) => call('POST', p, b),
    put: (p: string, b: object) => call('PUT', p, b),
    patch: (p: string, b: object) => call('PATCH', p, b),
    del: (p: string) => call('DELETE', p),
    /** POST with a new request id. */
    send: (p: string, b: object) => call('POST', p, { requestId: randomUUID(), ...b }),
    upload: async (data: Buffer, filename = 'bill.png') => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(data)]), filename);
      const res = await fetch(`${base}/proofs`, { method: 'POST', headers: { cookie }, body: form });
      return { status: res.status, body: (await res.json()) as any };
    },
    raw: (p: string) => fetch(base + p, { headers: { cookie } }),
  };
}

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

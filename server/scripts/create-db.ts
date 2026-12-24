import pg from 'pg';
import { config } from '../src/config.ts';

const url = new URL(config.databaseUrl);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = '/postgres';
const client = new pg.Client({ connectionString: url.href });
await client.connect();
const exists = (await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount;
if (!exists) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
console.log(exists ? `Database ${name} already exists` : `Created database ${name}`);
await client.end();

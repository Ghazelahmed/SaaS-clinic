// Applies database migrations in order, once each. Runs before `next build` on every deploy.
// Needs DATABASE_URL (the Supabase Postgres connection string) in the hosting environment.
// If DATABASE_URL is not set, it prints a warning and skips, so local builds still work.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');
const files = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

const url = process.env.DATABASE_URL;
if (!url) {
  console.warn('[migrate] DATABASE_URL is not set. Skipping database migrations.');
  process.exit(0);
}

// Supabase requires SSL. A local database (used for testing) does not support it.
const local = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
await client.connect();

try {
  await client.query(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);

  const { rows } = await client.query('select name from schema_migrations');
  const applied = new Set(rows.map((r) => r.name));

  // A database set up by hand before this script existed: its tables are already there,
  // so mark the earlier migrations as applied instead of running them again.
  if (applied.size === 0) {
    const { rows: existing } = await client.query("select to_regclass('public.clinics') as t");
    if (existing[0].t) {
      for (const f of files.filter((f) => f < '0006')) {
        await client.query('insert into schema_migrations (name) values ($1) on conflict do nothing', [f]);
        applied.add(f);
      }
      console.log(`[migrate] Existing database detected. Marked ${applied.size} earlier migration(s) as applied.`);
    }
  }

  let ran = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = readFileSync(join(dir, f), 'utf8');
    console.log(`[migrate] Applying ${f}`);
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into schema_migrations (name) values ($1)', [f]);
      await client.query('commit');
      ran++;
    } catch (err) {
      await client.query('rollback');
      console.error(`[migrate] ${f} failed and was rolled back: ${err.message}`);
      process.exit(1);
    }
  }
  console.log(ran ? `[migrate] Applied ${ran} migration(s).` : '[migrate] Database is up to date.');
} finally {
  await client.end();
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { closePool, DatabaseError, isDbDown, isOpen, openPool, run } from './database/client';

export { DatabaseError, isDbDown, isDuplicate, transaction, type Tx } from './database/client';
export { newId } from './database/columns';
export { rows } from './database/model';

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url));

/** What to do about it, in plain words. The address itself holds a password, so it is never repeated. */
function explain(err: unknown): string {
  const { code = '', message = '' } = err as { code?: string; message?: string };
  if (/ENOTFOUND|EAI_AGAIN/.test(code))
    return 'The database’s address can’t be found. Check the host name in DATABASE_URL and your internet connection.';
  if (/^28/.test(code)) return 'The database refused the user name or password in DATABASE_URL.';
  if (code === '3D000') return 'There is no database with the name at the end of DATABASE_URL.';
  if (/certificate|SSL|self.signed/i.test(message))
    return 'The database’s secure connection failed. Most hosted databases need "?sslmode=require" at the end of DATABASE_URL.';
  if (isDbDown(new DatabaseError(err as pg.DatabaseError)))
    return 'The database doesn’t answer. On your own computer, run "npm run db:up". For a hosted one, check that it isn’t paused and lets this computer in.';
  return 'The database connection failed.';
}

/** Changes to the tables that this version of KIOSK needs and the database doesn't have. */
async function pending(): Promise<number> {
  const { entries } = JSON.parse(readFileSync(`${MIGRATIONS}/meta/_journal.json`, 'utf8')) as {
    entries: unknown[];
  };
  const done = await run('select count(*) as n from drizzle.__drizzle_migrations').catch((err: unknown) => {
    // 42P01 and 3F000: nothing has ever been made here.
    if (err instanceof DatabaseError && /^(42P01|3F000)$/.test(err.code ?? '')) return { rows: [{ n: 0 }] };
    throw err;
  });
  return entries.length - (done.rows[0] as { n: number }).n;
}

export async function connectDb(url: string): Promise<void> {
  openPool(url);
  let behind: number;
  try {
    behind = await pending();
  } catch (err) {
    await closePool();
    throw new Error(explain(err), { cause: err });
  }
  if (behind > 0) {
    await closePool();
    throw new Error('The database’s tables are older than this version of KIOSK. Run "npm run migrate".');
  }
}

/** Brings the tables up to date. Safe to run again, and by two servers at once: the second waits, then finds nothing to do. */
export async function migrateDb(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(explain(err), { cause: err });
  }
  try {
    await client.query('select pg_advisory_lock(5462)');
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  } finally {
    await client.end();
  }
}

export async function dbReady(): Promise<boolean> {
  if (!isOpen()) return false;
  try {
    await Promise.race([
      run('select 1'),
      new Promise((_, no) => setTimeout(() => no(new Error('slow')), 2000).unref()),
    ]);
    return true;
  } catch {
    return false;
  }
}

export const disconnectDb = closePool;

import pg from 'pg';
import { actorNow } from '../country';

// Totals come back as big numbers. Every amount KIOSK stores fits a JavaScript number exactly.
for (const type of [pg.types.builtins.INT8, pg.types.builtins.NUMERIC])
  pg.types.setTypeParser(type, (value) => {
    const n = Number(value);
    if (Number.isInteger(n) && !Number.isSafeInteger(n)) throw new Error('A number is too large');
    return n;
  });

/** One piece of work that is saved whole or not at all. Pass it on as `{ session }`. */
export interface Tx {
  readonly client: pg.PoolClient;
  /** One connection does one thing at a time, so work that is started together waits its turn. */
  last: Promise<unknown>;
}

/**
 * Changes that belong together keep a connection until they are finished, and may need a second one for something on the
 * side. From one pool, enough of them at once would each wait for the other's. So those have a pool of their own.
 */
let pools: { single: pg.Pool; together: pg.Pool } | null = null;
const makePool = (url: string, max: number): pg.Pool => {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    // Short enough that nobody stares at a spinner.
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30_000,
    application_name: 'kiosk',
    // Sent as a command and not as a connection option, which some hosted databases refuse. Nothing uses the
    // connection until it is done.
    onConnect: async (client) => {
      await client.query(
        `set statement_timeout = '30s'; set lock_timeout = '10s'; set idle_in_transaction_session_timeout = '60s'; set timezone = 'UTC'`,
      );
    },
  });
  // An unused connection that breaks is replaced by the next query. Without this it would stop the server.
  pool.on('error', () => undefined);
  return pool;
};
export const openPool = (url: string): void => {
  pools = { single: makePool(url, 10), together: makePool(url, 10) };
};
export async function closePool(): Promise<void> {
  const old = pools;
  pools = null;
  await Promise.all([old?.single.end(), old?.together.end()]);
}
export const isOpen = () => pools !== null;

/** What went wrong, without the values: PostgreSQL repeats phone numbers in `detail`. */
export class DatabaseError extends Error {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
  constructor(cause: pg.DatabaseError & { code?: string }) {
    super(cause.message);
    this.name = 'DatabaseError';
    this.code = cause.code;
    this.constraint = cause.constraint;
  }
}
const codeOf = (err: unknown) => (err instanceof DatabaseError ? err.code : undefined);

/** Something that must be the only one already exists. */
export const isDuplicate = (err: unknown): boolean => codeOf(err) === '23505';

/** The database couldn't be reached. Nothing is wrong with the request, and it can be tried again. */
export const isDbDown = (err: unknown): boolean => {
  if (!(err instanceof DatabaseError)) return false;
  return (
    /^(08|57P|53300|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|EHOSTUNREACH|ENETUNREACH)/.test(
      err.code ?? '',
    ) || /Connection terminated|timeout exceeded when trying to connect|not connected/i.test(err.message)
  );
};

export async function run(
  text: string,
  values: unknown[] = [],
  session?: Tx | null,
): Promise<pg.QueryResult> {
  if (!pools) throw new DatabaseError({ message: 'The database is not connected' } as pg.DatabaseError);
  try {
    if (!session) return await pools.single.query(text, values);
    const mine = session.last.then(() => session.client.query(text, values));
    session.last = mine.catch(() => undefined);
    return await mine;
  } catch (err) {
    throw new DatabaseError(err as pg.DatabaseError);
  }
}

const TRIES = 30;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Everything in `work` is saved together, seeing the database as it was when it began. If somebody else changed the
 * same record meanwhile, all of it is undone and done again, so `work` must do nothing outside the database.
 */
export async function transaction<T>(work: (session: Tx) => Promise<T>): Promise<T> {
  let duplicates = 0;
  for (let attempt = 1; ; attempt++) {
    if (!pools) throw new DatabaseError({ message: 'The database is not connected' } as pg.DatabaseError);
    const client = await pools.together.connect().catch((err: pg.DatabaseError) => {
      throw new DatabaseError(err);
    });
    const session: Tx = { client, last: Promise.resolve() };
    let broken = false;
    try {
      await run('begin isolation level repeatable read', [], session);
      // For the triggers that write down who changed an order. It ends with the transaction.
      const actor = actorNow();
      if (actor) await run("select set_config('kiosk.actor', $1, true)", [actor], session);
      const result = await work(session);
      await run('commit', [], session);
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => (broken = true));
      const code = codeOf(err);
      // Two at once: the other finished first. A duplicate gets one more look, as the work may now see it is done.
      const again = code === '40001' || code === '40P01' || (code === '23505' && ++duplicates === 1);
      if (!again || attempt === TRIES) throw err;
    } finally {
      client.release(broken);
    }
    await pause(Math.random() * Math.min(100, 5 * attempt));
  }
}

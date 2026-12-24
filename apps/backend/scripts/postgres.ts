import { execFile, spawn } from 'node:child_process';
import { chmodSync, chownSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';

/**
 * A PostgreSQL that comes with "npm install", for development and tests on Windows, Mac and Linux. No Docker, no account.
 * It only listens to this computer. Never use it for real customers: see documentation/DEPLOYMENT_GUIDE.md.
 */
const exec = promisify(execFile);
const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform as 'win32'];
const programs = async () => {
  try {
    return (await import(`@embedded-postgres/${os}-${process.arch}`)) as { initdb: string; pg_ctl: string };
  } catch {
    throw new Error(
      `There is no built-in PostgreSQL for this computer (${process.platform} ${process.arch}). Set DATABASE_URL to another one.`,
    );
  }
};
// PostgreSQL refuses to run as the system administrator, which some containers do.
const NOBODY = 65534;
const as = process.getuid?.() === 0 ? { uid: NOBODY, gid: NOBODY } : undefined;

export async function startPostgres(dir: string, port: number, fast = false): Promise<void> {
  const { initdb, pg_ctl } = await programs();
  mkdirSync(dir, { recursive: true });
  if (as) chownSync(dir, as.uid, as.gid);
  const data = join(dir, 'data');
  if (!existsSync(join(data, 'PG_VERSION'))) {
    if (process.platform !== 'win32') for (const program of [initdb, pg_ctl]) chmodSync(program, 0o755);
    await exec(
      initdb,
      ['-D', data, '-U', 'kiosk', '--auth=trust', '--encoding=UTF8', '--locale=C'],
      as ?? {},
    );
    writeFileSync(
      join(data, 'postgresql.auto.conf'),
      [
        `port = ${port}`,
        `listen_addresses = '127.0.0.1'`,
        `unix_socket_directories = ''`,
        `max_connections = 300`,
        // A test's data is thrown away, so it needn't survive a power cut.
        ...(fast ? ['fsync = off', 'synchronous_commit = off', 'full_page_writes = off'] : []),
      ].join('\n'),
    );
  }
  const running = await exec(pg_ctl, ['-D', data, 'status'], as ?? {}).then(
    () => true,
    () => false,
  );
  if (!running)
    await new Promise<void>((done, fail) => {
      // Nothing is read from it: a program that keeps running would otherwise keep this one waiting.
      const start = ['-D', data, '-l', join(dir, 'log.txt'), '-w', 'start'];
      const child = spawn(pg_ctl, start, { ...as, stdio: 'ignore', windowsHide: true });
      child.on('error', fail);
      child.on('exit', (code) =>
        code ? fail(new Error(`PostgreSQL didn’t start. See ${join(dir, 'log.txt')}`)) : done(),
      );
    });
}
export async function stopPostgres(dir: string): Promise<void> {
  const { pg_ctl } = await programs();
  await exec(pg_ctl, ['-D', join(dir, 'data'), '-m', 'fast', '-w', 'stop'], as ?? {});
}

/** Makes the database at the end of the address if it isn't there. */
export async function createDatabase(url: string, template?: string): Promise<void> {
  const at = new URL(url);
  const name = decodeURIComponent(at.pathname.slice(1));
  at.pathname = '/postgres';
  const client = new pg.Client({ connectionString: at.toString() });
  await client.connect();
  try {
    await client.query(
      `create database ${client.escapeIdentifier(name)}${template ? ` template ${client.escapeIdentifier(template)}` : ''}`,
    );
  } catch (err) {
    if ((err as { code?: string }).code !== '42P04') throw err;
  } finally {
    await client.end();
  }
}

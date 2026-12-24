import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { createDatabase, startPostgres, stopPostgres } from '../scripts/postgres';
import { migrateDb } from '../src/db';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

/** One PostgreSQL for the whole run. Its tables are made once, by the real migrations, and copied for each test file. */
export default async function setup(project: TestProject) {
  const dir = mkdtempSync(join(tmpdir(), 'kiosk-postgres-'));
  const port = await freePort();
  await startPostgres(dir, port, true);
  const url = `postgresql://kiosk@127.0.0.1:${port}/ready_made`;
  await createDatabase(url);
  await migrateDb(url);
  project.provide('databaseUrl', url);
  return async () => {
    await stopPostgres(dir);
    rmSync(dir, { recursive: true, force: true });
  };
}

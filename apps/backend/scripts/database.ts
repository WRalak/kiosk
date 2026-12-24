/** npm run db:up / npm run db:down   the development database, kept in apps/backend/.postgres */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase, startPostgres, stopPostgres } from './postgres';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const dir = here('../.postgres');
const url = 'postgresql://kiosk@127.0.0.1:5462/kiosk';
if (process.argv[2] === 'stop') {
  await stopPostgres(dir).catch(() => undefined);
  console.log('The database is stopped. What is in it is kept.');
} else {
  await startPostgres(dir, 5462);
  await createDatabase(url);
  const env = here('../.env');
  if (existsSync(env) && !/^DATABASE_URL=/m.test(readFileSync(env, 'utf8'))) {
    appendFileSync(env, `\n# Added by "npm run db:up"\nDATABASE_URL=${url}\n`);
    console.log('Added DATABASE_URL to apps/backend/.env.');
  }
  console.log(`The database is running, at ${url}`);
}

import { createServer } from 'node:http';
import { createApp, createDeps } from './app';
import { connectDb, disconnectDb, migrateDb } from './db';
import { loadEnv, serviceStates, type Env } from './env';
import { createLogger } from './logger';
import { scheduleSweeper } from './services/payments';
import { scheduleMonitor } from './services/monitor';
import { Release } from './models/ops';
import { scheduleBroadcasts } from './services/broadcast';
import { schedulePurge } from './services/purge';
import { scheduleMoney } from './services/schedule';
import { attachSockets } from './services/tracking';

let env: Env;
try {
  env = loadEnv(process.env);
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger(env);
// On a server, deploy.sh does this first, with a database user that may change tables. The API's own may not.
if (env.KIOSK_ENV === 'development') await migrateDb(env.DATABASE_URL);
await connectDb(env.DATABASE_URL);
const deps = createDeps(env, logger);
schedulePurge(deps);
for (const s of serviceStates(env))
  if (s.state !== 'set') logger.warn(`${s.label} isn’t set up. ${s.without}`);
scheduleSweeper(deps);
scheduleMoney(deps);
scheduleMonitor(deps);
scheduleBroadcasts(deps);
if (env.RELEASE)
  await Release.updateOne({ id: env.RELEASE }, { $setOnInsert: { startedAt: new Date() } }, { upsert: true });
const server = createServer(createApp(deps));
const live = attachSockets(server, deps);
server.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.KIOSK_ENV }, 'KIOSK API is up'));

for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.once(event, (err: unknown) => {
    // The state is unknown now, so stop. The host starts a fresh process.
    logger.fatal({ err }, 'The API crashed');
    void deps.report('server', err, { message: 'The API crashed' }).finally(() => process.exit(1));
    setTimeout(() => process.exit(1), 3000).unref();
  });
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'Shutting down');
    void live.close();
    // Finish requests and the work they started, such as a payment check, before letting go of the database.
    server.close(
      () =>
        void deps
          .idle()
          .then(disconnectDb)
          .then(() => process.exit(0)),
    );
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 25_000).unref();
  });
}

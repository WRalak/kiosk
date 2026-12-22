import { createServer } from 'node:http';
import { createApp, createDeps } from './app';
import { connectDb, disconnectDb } from './db';
import { loadEnv, type Env } from './env';
import { createLogger } from './logger';
import { scheduleSweeper } from './services/payments';
import { schedulePurge } from './services/purge';

let env: Env;
try {
  env = loadEnv(process.env);
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger(env);
await connectDb(env.MONGODB_URI);
schedulePurge(logger);
const deps = createDeps(env, logger);
if (!deps.mpesa) logger.warn('Daraja is not configured: payments are simulated');
scheduleSweeper(deps);
const server = createServer(createApp(deps));
server.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.KIOSK_ENV }, 'KIOSK API is up'));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'Shutting down');
    server.close(() => void disconnectDb().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}

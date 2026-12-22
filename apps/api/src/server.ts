import { createServer } from 'node:http';
import { createApp, createDeps } from './app';
import { connectDb, disconnectDb } from './db';
import { loadEnv, type Env } from './env';
import { createLogger } from './logger';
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
const server = createServer(createApp(createDeps(env, logger)));
server.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.KIOSK_ENV }, 'KIOSK API is up'));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info({ signal }, 'Shutting down');
    server.close(() => void disconnectDb().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}

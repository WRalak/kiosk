import { pino, type DestinationStream, type Logger } from 'pino';
import type { Env } from './env';

// Request bodies are never logged. These paths catch anything passed to the logger by hand.
const SECRET_KEYS = ['code', 'pin', 'token', 'password', 'authorization', 'cookie', 'deliveryPin'];

export function createLogger(env: Pick<Env, 'LOG_LEVEL'>, destination?: DestinationStream): Logger {
  const options = {
    level: env.LOG_LEVEL,
    redact: {
      paths: [...SECRET_KEYS.flatMap((k) => [k, `*.${k}`, `*.*.${k}`]), 'req.headers["x-service-token"]'],
      censor: '[redacted]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from './env';
import { errorHandler, notFoundHandler, tooMany } from './http/errors';
import { Api } from './http/route';
import { healthRoutes } from './modules/health';

export interface Deps {
  env: Env;
  logger: Logger;
}

export function buildApi(_deps: Deps): Api {
  const api = new Api();
  healthRoutes(api);
  return api;
}

export function createApp(deps: Deps): Express {
  const { env, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Only the path: query strings can carry personal data, and some paths carry secrets.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0]!.replace(/(\/mpesa\/callback\/).*/, '$1[redacted]'),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS }));
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: (req) => req.path.startsWith('/health'),
      handler: (_req, _res, next) => next(tooMany(60, 'Too many requests. Try again in a minute.')),
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  const api = buildApi(deps);
  app.use(api.router);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

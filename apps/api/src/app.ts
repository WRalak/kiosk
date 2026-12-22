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
import { adminRoutes } from './modules/admin';
import { authRoutes } from './modules/auth';
import { businessRoutes } from './modules/business';
import { catalogRoutes } from './modules/catalog';
import { customerRoutes } from './modules/customer';
import { healthRoutes } from './modules/health';
import { meRoutes } from './modules/me';
import { paymentRoutes } from './modules/payments';
import { riderRoutes } from './modules/rider';
import { Vault } from './services/crypto';
import { createMpesa, type Mpesa } from './services/mpesa';
import { createSms, type SmsSender } from './services/sms';

export interface Deps {
  env: Env;
  logger: Logger;
  vault: Vault;
  sms: SmsSender;
  /** Null when Daraja isn't configured; payments are then simulated. Never null in production. */
  mpesa: Mpesa | null;
  /** Runs work after the response has gone, and logs it if it fails. */
  background(work: Promise<unknown>, label: string): void;
}

export function createDeps(env: Env, logger: Logger): Deps {
  return {
    env,
    logger,
    vault: new Vault(env.SESSION_PEPPER),
    sms: createSms(env, logger),
    mpesa: createMpesa(env),
    background: (work, label) => void work.catch((err: unknown) => logger.error({ err }, `${label} failed`)),
  };
}

export function buildApi(deps: Deps): Api {
  const api = new Api();
  healthRoutes(api);
  authRoutes(api, deps);
  meRoutes(api, deps);
  catalogRoutes(api, deps);
  customerRoutes(api, deps);
  paymentRoutes(api, deps);
  businessRoutes(api, deps);
  riderRoutes(api, deps);
  adminRoutes(api, deps);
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
      // Safaricom calls from few addresses; losing a callback would delay a payment.
      skip: (req) => req.path.startsWith('/health') || req.path.startsWith('/v1/payments/mpesa/callback/'),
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

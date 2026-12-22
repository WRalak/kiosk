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
import { consoleMoneyRoutes } from './modules/console-money';
import { consoleOpsRoutes } from './modules/console-ops';
import { consoleSettingsRoutes } from './modules/console-settings';
import { salesRoutes } from './modules/sales';
import { shopRoutes } from './modules/shop';
import { fileRoutes } from './modules/files';
import { rewardRoutes } from './modules/rewards';
import { trackingRoutes } from './modules/tracking';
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
import { expoPush, type PushSender } from './services/notify';
import { createStorage, type Storage } from './services/storage';
import { silent, type Live } from './services/tracking';
import { createSms, type SmsSender } from './services/sms';

export interface Deps {
  env: Env;
  logger: Logger;
  vault: Vault;
  sms: SmsSender;
  /** Null when Daraja isn't configured; payments are then simulated. Never null in production. */
  mpesa: Mpesa | null;
  storage: Storage;
  push: PushSender;
  /** Sends to people following an order live. Replaced once the socket server is attached. */
  live: Live;
  /** Runs work after the response has gone, and logs it if it fails. */
  background(work: Promise<unknown>, label: string): void;
}

export function createDeps(env: Env, logger: Logger): Deps {
  const vault = new Vault(env.SESSION_PEPPER);
  return {
    env,
    logger,
    vault,
    storage: createStorage(env, vault),
    push: expoPush(),
    live: silent,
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
  shopRoutes(api, deps);
  salesRoutes(api, deps);
  riderRoutes(api, deps);
  fileRoutes(api, deps);
  rewardRoutes(api, deps);
  trackingRoutes(api, deps);
  adminRoutes(api, deps);
  consoleOpsRoutes(api, deps);
  consoleMoneyRoutes(api, deps);
  consoleSettingsRoutes(api, deps);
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
          path: req.url.split('?')[0]!.replace(/(\/mpesa\/(?:callback|result|timeout)\/).*/, '$1[redacted]'),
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
      skip: (req) =>
        req.path.startsWith('/health') ||
        /^\/v1\/payments\/mpesa\/(callback|result|timeout)\//.test(req.path),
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

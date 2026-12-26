import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import cors from 'cors';
import express, { type Express } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from './env';
import { safeEqual } from './services/crypto';
import { createErrorHandler, notFoundHandler, tooMany } from './http/errors';
import { deviceOf } from './middleware/device';
import { Api } from './http/route';
import { adminRoutes } from './modules/admin';
import { applicationRoutes } from './modules/applications';
import { consoleMoneyRoutes } from './modules/console-money';
import { consoleTeamRoutes } from './modules/console-team';
import { consoleGoodsRoutes } from './modules/console-goods';
import { consoleOpsRoutes } from './modules/console-ops';
import { consoleCareRoutes } from './modules/console-care';
import { consoleControlRoutes } from './modules/console-control';
import { consoleBoardRoutes } from './modules/console-boards';
import { consoleDashboardRoutes } from './modules/console-dashboard';
import { consoleTrustRoutes } from './modules/console-trust';
import { consoleWatchRoutes } from './modules/console-watch';
import { consoleInsightRoutes } from './modules/console-insights';
import { consoleMessageRoutes } from './modules/console-messages';
import { consoleSettingsRoutes } from './modules/console-settings';
import { consoleSystemRoutes } from './modules/console-system';
import { salesRoutes } from './modules/sales';
import { shopRoutes } from './modules/shop';
import { trustRoutes } from './modules/trust';
import { fileRoutes } from './modules/files';
import { rewardRoutes } from './modules/rewards';
import { trackingRoutes } from './modules/tracking';
import { authRoutes } from './modules/auth';
import { businessRoutes } from './modules/business';
import { catalogRoutes } from './modules/catalog';
import { customerRoutes } from './modules/customer';
import { healthRoutes } from './modules/health';
import { meRoutes } from './modules/me';
import { recipientRoutes } from './modules/recipient';
import { paymentRoutes } from './modules/payments';
import { riderRoutes } from './modules/rider';
import { Vault } from './services/crypto';
import { marketRoutes } from './modules/market';
import { licenceRoutes } from './modules/licences';
import { counterRoutes } from './modules/counter';
import { createGateways, type Gateways } from './services/gateways';
import { country } from './middleware/country';
import { createMpesa, type Mpesa } from './services/mpesa';
import { expoPush, type PushSender } from './services/notify';
import { createStorage, type Storage } from './services/storage';
import { createReport, type Report } from './services/faults';
import { silent, type Live } from './services/tracking';
import { answered } from './services/metrics';
import { createMail, type Mailer } from './services/mail';
import { createSms, type SmsSender } from './services/sms';

export interface Deps {
  env: Env;
  logger: Logger;
  vault: Vault;
  sms: SmsSender;
  /** Null when no mail service is set up. Links for staff are then shown to whoever made them. */
  mail: Mailer | null;
  /** Null when Daraja isn't configured; payments are then simulated. Never null in production. */
  mpesa: Mpesa | null;
  /** The other payment providers that have been set up, by country. */
  gateways: Gateways;
  storage: Storage;
  push: PushSender;
  /** Sends to people following an order live. Replaced once the socket server is attached. */
  live: Live;
  /** Logs a failure and counts it for the monitor. Never throws. */
  report: Report;
  /** For calls to alert services. */
  http: typeof fetch;
  /** Runs work after the response has gone, and logs it if it fails. */
  background(work: Promise<unknown>, label: string): void;
  /** Waits for that work before the process stops. */
  idle(): Promise<unknown>;
}

export function createDeps(env: Env, logger: Logger): Deps {
  const vault = new Vault(env.SESSION_PEPPER);
  const report = createReport(logger, env.RELEASE);
  const working = new Set<Promise<unknown>>();
  return {
    env,
    logger,
    vault,
    storage: createStorage(env, vault),
    push: expoPush(),
    live: silent,
    sms: createSms(env, logger),
    mail: createMail(env),
    mpesa: createMpesa(env),
    gateways: createGateways(env),
    report,
    http: fetch,
    background: (work, label) => {
      const done = work
        .catch((err: unknown) => report('job', err, { message: `${label} failed` }))
        .finally(() => working.delete(done));
      working.add(done);
    },
    idle: () => Promise.all(working),
  };
}

export function buildApi(deps: Deps): Api {
  const api = new Api();
  healthRoutes(api, deps);
  authRoutes(api, deps);
  meRoutes(api, deps);
  trustRoutes(api, deps);
  catalogRoutes(api, deps);
  marketRoutes(api, deps);
  customerRoutes(api, deps);
  recipientRoutes(api, deps);
  paymentRoutes(api, deps);
  businessRoutes(api, deps);
  shopRoutes(api, deps);
  counterRoutes(api, deps);
  licenceRoutes(api, deps);
  salesRoutes(api, deps);
  riderRoutes(api, deps);
  fileRoutes(api, deps);
  rewardRoutes(api, deps);
  trackingRoutes(api, deps);
  adminRoutes(api, deps);
  applicationRoutes(api, deps);
  consoleOpsRoutes(api, deps);
  consoleGoodsRoutes(api, deps);
  consoleMoneyRoutes(api, deps);
  consoleSettingsRoutes(api, deps);
  consoleControlRoutes(api, deps);
  consoleTeamRoutes(api, deps);
  consoleCareRoutes(api, deps);
  consoleInsightRoutes(api, deps);
  consoleMessageRoutes(api, deps);
  consoleTrustRoutes(api, deps);
  consoleWatchRoutes(api, deps);
  consoleBoardRoutes(api, deps);
  consoleDashboardRoutes(api, deps);
  consoleSystemRoutes(api, deps);
  return api;
}

export function createApp(deps: Deps): Express {
  const { env, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  // The console's server calls on behalf of a browser. Limits and the audit log need that browser's address,
  // and only a caller holding the service token may name it.
  app.use((req, _res, next) => {
    const behalf = req.get('x-client-ip');
    if (behalf && isIP(behalf) && safeEqual(req.get('x-service-token') ?? '', env.ADMIN_SERVICE_TOKEN))
      Object.defineProperty(req, 'ip', { value: behalf });
    next();
  });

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
          path: req.url
            .split('?')[0]!
            .replace(/(\/(?:mpesa\/(?:callback|result|timeout)|hooks\/\w+\/\w+)\/).*/, '$1[redacted]'),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use((req, res, next) => {
    const from = performance.now();
    // The pattern, such as /v1/orders/:id, so nothing about a person is counted.
    res.on('finish', () => {
      const route = (req.route as { path?: string } | undefined)?.path;
      if (route) answered(`${req.method} ${route}`, performance.now() - from, res.statusCode);
    });
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS }));
  // Kenyan mobile networks put many people behind one address, so the tight limit follows the sign-in and the
  // address only has a high ceiling. Codes, sign-ins and payments have limits of their own.
  const perMinute = (limit: number, keyGenerator: (req: express.Request) => string) =>
    rateLimit({
      windowMs: 60_000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator,
      // Safaricom calls from few addresses; losing a callback would delay a payment.
      skip: (req) =>
        req.path.startsWith('/health') ||
        /^\/v1\/payments\/(mpesa\/(callback|result|timeout)|hooks)\//.test(req.path),
      handler: (_req, _res, next) => next(tooMany(60, 'Too many requests. Try again in a minute.')),
    });
  const byAddress = (req: express.Request) => ipKeyGenerator(req.ip ?? 'unknown');
  app.use(perMinute(3000, byAddress));
  app.use(
    perMinute(300, (req) => {
      const token = req.get('authorization');
      if (token) return createHash('sha256').update(token).digest('base64url');
      // People browsing before they sign in are told apart by device, not by the address they share.
      return deviceOf(req) ?? `ip:${byAddress(req)}`;
    }),
  );
  app.use(
    express.json({
      limit: '100kb',
      // Some providers sign the exact bytes they send.
      verify: (req, _res, raw) => {
        if (req.url?.startsWith('/v1/payments/hooks/')) Object.assign(req, { raw: Buffer.from(raw) });
      },
    }),
  );
  app.use(country);

  const api = buildApi(deps);
  app.use(api.router);
  app.use(notFoundHandler);
  app.use(createErrorHandler(deps.report));
  return app;
}

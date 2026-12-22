import { crashBody, healthResponse, okResponse } from '@kiosk/shared';
import { dbReady } from '../db';
import { safeEqual } from '../services/crypto';
import type { Deps } from '../app';
import { consume } from '../services/rate-limit';
import { deviceOf } from '../middleware/device';
import type { Api } from '../http/route';

export function healthRoutes(api: Api, { env, report }: Deps): void {
  const version = env.RELEASE && { version: env.RELEASE };
  api.route({
    method: 'get',
    path: '/health',
    summary: 'The process is up',
    tag: 'Health',
    security: 'public',
    response: healthResponse,
    handler: async () => ({ status: 'ok' as const, ...version }),
  });
  api.route({
    method: 'get',
    path: '/health/ready',
    summary: 'The process can reach the database',
    tag: 'Health',
    security: 'public',
    response: healthResponse,
    handler: async (_input, _req, res) => {
      if (await dbReady()) return { status: 'ok' as const, ...version };
      res.status(503);
      return { status: 'unavailable' as const };
    },
  });
  api.route({
    method: 'post',
    path: '/v1/crashes',
    summary: 'The app or console reports that it broke. Numbers and addresses are removed before it is kept.',
    tag: 'Health',
    security: 'public',
    body: crashBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await consume(`crash:${deviceOf(req) ?? req.ip}`, 10, 3600);
      // Only the console's own server may speak for the console.
      const kind =
        body.source === 'console' && safeEqual(req.get('x-service-token') ?? '', env.ADMIN_SERVICE_TOKEN)
          ? 'console'
          : 'app';
      await report(kind, body.message, {
        message: body.message,
        detail: [body.platform, body.screen, body.stack].filter(Boolean).join('\n'),
        ...(body.version && { version: body.version }),
      });
      return { ok: true as const };
    },
  });
}

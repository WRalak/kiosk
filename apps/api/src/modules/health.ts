import { healthResponse } from '@kiosk/shared';
import { dbReady } from '../db';
import type { Api } from '../http/route';

export function healthRoutes(api: Api): void {
  api.route({
    method: 'get',
    path: '/health',
    summary: 'The process is up',
    tag: 'Health',
    security: 'public',
    response: healthResponse,
    handler: async () => ({ status: 'ok' as const }),
  });
  api.route({
    method: 'get',
    path: '/health/ready',
    summary: 'The process can reach the database',
    tag: 'Health',
    security: 'public',
    response: healthResponse,
    handler: async (_input, _req, res) => {
      if (await dbReady()) return { status: 'ok' as const };
      res.status(503);
      return { status: 'unavailable' as const };
    },
  });
}

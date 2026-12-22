import { riderResponse } from '@kiosk/shared';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Rider } from '../models/marketplace';

export function riderRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);

  api.route({
    method: 'get',
    path: '/v1/rider/me',
    summary: 'The signed-in rider',
    tag: 'Rider',
    security: 'session',
    use: requireRole('rider'),
    response: riderResponse,
    handler: async (_input, req) => {
      const rider = await Rider.findById(auth(req).riderId).orFail();
      return {
        id: String(rider._id),
        vehicle: rider.vehicle,
        plate: rider.plate ?? null,
        estate: rider.estate,
        status: rider.status,
      };
    },
  });
}

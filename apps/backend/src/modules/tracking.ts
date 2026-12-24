import { STAFF_ACCESS } from '@kiosk/shared-types';
import { objectId, tracking } from '@kiosk/validation';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Order } from '../models/marketplace';
import { openRole } from '../services/accounts';
import { trackingOf } from '../services/tracking';

/** The first position, and the fallback when the live connection can't be opened. */
export function trackingRoutes(api: Api, deps: Deps): void {
  api.route({
    method: 'get',
    path: '/v1/tracking/:orderId',
    summary: 'Where an order is. Only its customer, its business and its rider can see.',
    tag: 'Tracking',
    security: 'session',
    use: [guards(deps).signedIn],
    params: z.object({ orderId: objectId }),
    response: tracking,
    handler: async ({ params }, req) => {
      const { account, activeRole } = auth(req);
      const role = await openRole(account._id, activeRole);
      if (role.staff && !STAFF_ACCESS[role.staff.staffRole].includes('orders')) throw notFound();
      const scope =
        activeRole === 'customer'
          ? { customerId: account._id }
          : activeRole === 'business'
            ? { businessId: role.staff!.businessId }
            : { riderId: role.riderId! };
      const order = await Order.findOne({ _id: params.orderId, ...scope });
      if (!order) throw notFound('Order not found.');
      return trackingOf(order);
    },
  });
}

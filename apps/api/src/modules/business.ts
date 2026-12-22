import {
  businessOrder,
  businessOrdersResponse,
  businessProductsResponse,
  businessResponse,
  objectId,
} from '@kiosk/shared';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { guards, staffOf } from '../middleware/auth';
import { Business, Order, Product } from '../models/marketplace';

type OrderDoc = InstanceType<typeof Order>;
const toOrder = (o: OrderDoc): z.input<typeof businessOrder> => ({
  id: String(o._id),
  number: o.number,
  status: o.status,
  paymentMethod: o.paymentMethod,
  paymentStatus: o.paymentStatus,
  total: o.total,
  placedAt: o.createdAt.toISOString(),
});

/** Every query here is scoped to the staff member's own business, taken from the session. */
export function businessRoutes(api: Api, deps: Deps): void {
  const { requireStaff } = guards(deps);
  const common = { tag: 'Business', security: 'session' } as const;

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/me',
    summary: 'The business this person works for',
    use: requireStaff(),
    response: businessResponse,
    handler: async (_input, req) => {
      const b = await Business.findById(staffOf(req).businessId).orFail();
      return { ...b.toObject(), id: String(b._id) };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/orders',
    summary: 'Latest orders',
    use: requireStaff('orders'),
    response: businessOrdersResponse,
    handler: async (_input, req) => {
      const orders = await Order.find({ businessId: staffOf(req).businessId })
        .sort({ createdAt: -1 })
        .limit(100);
      return { orders: orders.map(toOrder) };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/orders/:id',
    summary: 'One order',
    use: requireStaff('orders'),
    params: z.object({ id: objectId }),
    response: businessOrder,
    handler: async ({ params }, req) => {
      const order = await Order.findOne({ _id: params.id, businessId: staffOf(req).businessId });
      // Another business's order looks the same as one that doesn't exist.
      if (!order) throw notFound('Order not found.');
      return toOrder(order);
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/products',
    summary: 'Products',
    use: requireStaff('products'),
    response: businessProductsResponse,
    handler: async (_input, req) => {
      const products = await Product.find({ businessId: staffOf(req).businessId }).sort({
        section: 1,
        name: 1,
      });
      return { products: products.map((p) => ({ ...p.toObject(), id: String(p._id) })) };
    },
  });
}

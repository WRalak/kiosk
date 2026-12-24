import { BUSINESS_ORDER_MOVES, STAFF_ACCESS, type StaffRole } from '@kiosk/shared-types';
import {
  adjustStockBody,
  adjustStockResponse,
  businessOrder,
  businessOrdersResponse,
  businessOrderStatusBody,
  businessResponse,
  objectId,
  openBody,
  stockHistoryResponse,
  type businessOrderSummary,
} from '@kiosk/validation';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, staffOf } from '../middleware/auth';
import { StockMove } from '../models/commerce';
import { Account, type AccountDoc } from '../models/identity';
import {
  Business,
  Order,
  Product,
  Rider,
  Staff,
  type BusinessDoc,
  type OrderDoc,
} from '../models/marketplace';
import { photo } from '../services/catalog';
import { orderChanged } from '../services/events';
import { dispatch } from '../services/jobs';
import { closeOrder, completeOrder, isClosed, moveOrder } from '../services/orders';
import { moveStock } from '../services/stock';
import { toItems, toOrderAddress } from './order-view';

const summary = (o: OrderDoc, customer: AccountDoc | undefined): z.input<typeof businessOrderSummary> => ({
  id: String(o._id),
  number: o.number,
  status: o.status,
  paymentMethod: o.paymentMethod,
  paymentStatus: o.paymentStatus,
  total: o.total,
  placedAt: o.createdAt.toISOString(),
  scheduledFor: o.scheduledFor?.toISOString() ?? null,
  customer: { name: customer?.name || 'Customer', estate: o.address?.estate ?? null },
  items: toItems(o),
});

/** How long after an order a shop can still see the customer's number and address. */
const CONTACT_DAYS = 7;

async function detail(o: OrderDoc): Promise<z.input<typeof businessOrder>> {
  const [customer, rider] = await Promise.all([
    Account.findById(o.customerId),
    o.riderId && !isClosed(o.status) ? Rider.findById(o.riderId) : null,
  ]);
  const riderAccount = rider && (await Account.findById(rider.accountId));
  // Long enough to sort out a problem. After that the shop has no more need of where somebody lives.
  const closed = isClosed(o.status) && (o.history.at(-1)?.at ?? o.createdAt);
  const reachable = !closed || Date.now() - closed.getTime() < CONTACT_DAYS * 86_400_000;
  const address = toOrderAddress(o);
  return {
    ...summary(o, customer ?? undefined),
    customer: {
      name: customer?.name || 'Customer',
      phone: reachable && customer && !customer.deletion ? customer.phone : null,
      estate: o.address?.estate ?? null,
    },
    address:
      address && !reachable
        ? {
            ...address,
            landmark: '',
            building: '',
            street: null,
            house: null,
            directions: null,
            phone: null,
          }
        : address,
    instructions: reachable ? (o.instructions ?? null) : null,
    subtotal: o.subtotal,
    discount: o.discount,
    deliveryFee: o.deliveryFee,
    deliveryMode: o.deliveryMode ?? null,
    history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
    reason: o.closeReason ?? null,
    rider:
      rider && riderAccount
        ? { name: riderAccount.name, phone: riderAccount.phone, plate: rider.plate ?? null }
        : null,
  };
}

/** An M-Pesa order stays out of sight until Safaricom has confirmed the money. */
export const VISIBLE = {
  $or: [
    { paymentMethod: 'cash' as const },
    { paymentStatus: { $in: ['paid' as const, 'refunded' as const] } },
  ],
};

export const toBusiness = (b: BusinessDoc, staffRole: StaffRole): z.input<typeof businessResponse> => ({
  id: String(b._id),
  name: b.name,
  category: b.category,
  estate: b.estate,
  landmark: b.landmark,
  opensAt: b.opensAt,
  closesAt: b.closesAt,
  open: b.open,
  status: b.status,
  phone: b.phone ?? null,
  till: `${b.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${b.till}`,
  minOrder: b.minOrder,
  deliveryModes: b.deliveryModes,
  cover: photo(b.cover),
  staffRole,
  permissions: [...STAFF_ACCESS[staffRole]],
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
      const { businessId, staffRole } = staffOf(req);
      return toBusiness(await Business.findById(businessId).orFail(), staffRole);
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
      const orders = await Order.find({ businessId: staffOf(req).businessId, ...VISIBLE })
        .sort({ createdAt: -1 })
        .limit(100);
      const customers = await Account.find({ _id: { $in: orders.map((o) => o.customerId) } });
      return {
        orders: orders.map((o) =>
          summary(
            o,
            customers.find((c) => c._id.equals(o.customerId)),
          ),
        ),
      };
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
      const order = await Order.findOne({
        _id: params.id,
        businessId: staffOf(req).businessId,
        ...VISIBLE,
      });
      // Another business's order looks the same as one that doesn't exist.
      if (!order) throw notFound('Order not found.');
      return detail(order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/orders/:id/status',
    summary: 'Move an order on',
    use: requireStaff('orders'),
    params: z.object({ id: objectId }),
    body: businessOrderStatusBody,
    response: businessOrder,
    handler: async ({ params, body }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account._id;
      const scope = { _id: params.id, businessId, ...VISIBLE };
      const from = BUSINESS_ORDER_MOVES[body.status];
      const order = await mongoose.connection.transaction(async (session) => {
        switch (body.status) {
          case 'rejected':
          case 'cancelled':
            return closeOrder(scope, from, body.status, by, body.reason, session);
          case 'ready': {
            // A customer who chose pickup can't be sent a rider, and one who paid for delivery must get it.
            const pickup = body.deliveryMode === 'pickup';
            const wrong = await Order.exists({
              ...scope,
              deliveryMode: pickup ? { $ne: 'pickup' } : 'pickup',
            }).session(session);
            if (wrong)
              throw new ApiError(
                409,
                'WRONG_MODE',
                pickup ? 'The customer paid for delivery.' : 'The customer is collecting this order.',
              );
            const ready = await moveOrder(scope, from, 'ready', session, {
              deliveryMode: body.deliveryMode,
            });
            if (body.deliveryMode === 'kiosk_rider') await dispatch(ready, session);
            return ready;
          }
          case 'on_the_way':
            return moveOrder(scope, from, 'on_the_way', session, {}, { deliveryMode: 'own_staff' });
          case 'delivered':
            // KIOSK riders finish their own deliveries, with the customer's PIN.
            return completeOrder(scope, from, session, {
              $and: [
                {
                  $or: [
                    { deliveryMode: 'pickup', status: 'ready' },
                    { deliveryMode: 'own_staff', status: 'on_the_way' },
                  ],
                },
              ],
            });
          default:
            return moveOrder(scope, from, body.status, session);
        }
      });
      orderChanged(deps, order._id);
      return detail(order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/open',
    summary: 'Open or close for orders',
    use: requireStaff('profile'),
    body: openBody,
    response: businessResponse,
    handler: async ({ body }, req) => {
      const b = await Business.findOneAndUpdate(
        { _id: staffOf(req).businessId, status: 'active' },
        { $set: { open: body.open } },
        { returnDocument: 'after' },
      );
      if (!b) throw new ApiError(409, 'NOT_ACTIVE', 'This business can’t take orders at the moment.');
      return toBusiness(b, staffOf(req).staffRole);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/inventory/:id/adjust',
    summary: 'Change stock, with a reason',
    use: requireStaff('inventory'),
    params: z.object({ id: objectId }),
    body: adjustStockBody,
    response: adjustStockResponse,
    handler: async ({ params, body }, req) => {
      const stock = await mongoose.connection.transaction((session) =>
        moveStock(
          {
            ...body,
            productId: new Types.ObjectId(params.id),
            businessId: staffOf(req).businessId,
            by: auth(req).account._id,
          },
          session,
        ),
      );
      return { productId: params.id, stock };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/inventory/history',
    summary: 'Who changed stock, and why',
    use: requireStaff('inventory'),
    response: stockHistoryResponse,
    handler: async (_input, req) => {
      const { businessId } = staffOf(req);
      const moves = await StockMove.find({ businessId }).sort({ createdAt: -1, _id: -1 }).limit(100);
      const [products, people, staff] = await Promise.all([
        Product.find({ _id: { $in: moves.map((m) => m.productId) } }).select('name'),
        Account.find({ _id: { $in: moves.map((m) => m.by) } }).select('name'),
        Staff.distinct('accountId', { businessId }),
      ]);
      return {
        moves: moves.map((m) => ({
          id: String(m._id),
          product: products.find((p) => p._id.equals(m.productId))?.name ?? 'Removed product',
          change: m.change,
          balance: m.balance,
          reason: m.reason,
          // Someone working on inventory doesn't need to see which customer ordered.
          by: staff.some((id) => id.equals(m.by))
            ? (people.find((p) => p._id.equals(m.by))?.name ?? 'Staff')
            : 'Customer order',
          at: m.createdAt.toISOString(),
        })),
      };
    },
  });
}

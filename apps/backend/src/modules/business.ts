import {
  BUSINESS_ORDER_MOVES,
  CLOSED_ORDER_STATUSES,
  STAFF_ACCESS,
  type StaffRole,
} from '@kiosk/shared-types';
import {
  adjustStockBody,
  adjustStockResponse,
  businessOrder,
  businessOrdersResponse,
  businessOrderStatusBody,
  businessResponse,
  carriersResponse,
  objectId,
  openBody,
  pauseBody,
  reopenBody,
  setHoursBody,
  stockHistoryResponse,
  shortageBody,
  type businessOrderSummary,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import { transaction, type Tx } from '../db';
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
import { photo, serviceOf } from '../services/catalog';
import { configAt } from '../services/config';
import { hoursForShop, pauseShop, reopenShop, setHours } from '../services/hours';
import { orderChanged } from '../services/events';
import { dispatch } from '../services/jobs';
import { noteOrder } from '../services/order-record';
import { checkProof } from '../services/proof';
import { checkHandover, noted } from '../services/restricted';
import { closeOrder, completeOrder, isClosed, moveOrder } from '../services/orders';
import { askAbout, checkAnswered, takeBack } from '../services/shortage-steps';
import { toShortages } from '../services/shortages';
import { spendProof } from '../services/storage';
import { moveStock } from '../services/stock';
import { toItems, toOrderAddress } from './order-view';

/** An order that the shop hands over itself: at its counter, or by its own staff at the door. */
const BY_THE_SHOP = {
  $or: [
    { deliveryMode: 'pickup' as const, status: 'ready' as const },
    { deliveryMode: 'own_staff' as const, status: 'on_the_way' as const },
  ],
};

const summary = (o: OrderDoc, customer: AccountDoc | undefined): z.input<typeof businessOrderSummary> => ({
  id: String(o.id),
  number: o.number,
  status: o.status,
  paymentMethod: o.paymentMethod,
  paymentStatus: o.paymentStatus,
  total: o.total,
  placedAt: o.createdAt.toISOString(),
  scheduledFor: o.scheduledFor?.toISOString() ?? null,
  customer: { name: customer?.name || 'Customer', estate: o.address?.estate ?? null },
  items: toItems(o),
  forOther: o.recipient
    ? { name: o.recipient.name ?? 'Someone else', gift: o.recipient.gift ?? false }
    : null,
});

/** How long after an order a shop can still see the customer's number and address. */
const CONTACT_DAYS = 7;

/** Who from the shop is bringing it. */
export async function carrierOf(o: OrderDoc): Promise<string | null> {
  const member = o.carrierId && (await Staff.findById(o.carrierId));
  return member ? (await Account.findById(member.accountId))?.name || 'Staff' : null;
}

async function detail(o: OrderDoc): Promise<z.input<typeof businessOrder>> {
  const [business, customer, rider] = await Promise.all([
    Business.findById(o.businessId).orFail(),
    Account.findById(o.customerId),
    o.riderId && !isClosed(o.status) ? Rider.findById(o.riderId) : null,
  ]);
  const riderAccount = rider && (await Account.findById(rider.accountId));
  // Long enough to sort out a problem. After that the shop has no more need of where somebody lives.
  const closed = isClosed(o.status) && (o.history.at(-1)?.at ?? o.createdAt);
  const reachable = !closed || Date.now() - closed.getTime() < CONTACT_DAYS * 86_400_000;
  const address = toOrderAddress(o);
  const to = o.recipient;
  /** A KIOSK rider finds the recipient, so the shop needs their number and door only when its own staff go. */
  const own =
    o.deliveryMode === 'own_staff' || (!o.deliveryMode && !business.deliveryModes.includes('kiosk_rider'));
  const seesDoor = reachable && (!to || own);
  return {
    ...summary(o, customer ?? undefined),
    customer: {
      name: customer?.name || 'Customer',
      phone: reachable && customer && !customer.deletion ? customer.phone : null,
      estate: o.address?.estate ?? null,
    },
    address:
      address && !seesDoor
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
    carrier: await carrierOf(o),
    idAge: o.idAge ?? null,
    ...(await toShortages(o.id)),
    recipient: to
      ? {
          name: to.name ?? 'Someone else',
          phone: seesDoor ? (to.phone ?? null) : null,
          altPhone: seesDoor ? (to.altPhone ?? null) : null,
          gift: to.gift ?? false,
          message: reachable ? (to.message ?? null) : null,
        }
      : null,
  };
}

/** Customers who are late still get a fair chance to come. */
const WAIT_TO_COLLECT = 60 * 60_000;
/** The shop's own staff couldn't hand it over, or nobody came for it. The same end as when a KIOSK rider can't. */
async function notHandedOver(scope: object, reason: string, by: string, session: Tx): Promise<OrderDoc> {
  const order = await Order.findOne({ $and: [scope, BY_THE_SHOP] }).session(session);
  if (!order)
    throw new ApiError(409, 'ORDER_MOVED_ON', 'This order has changed. Refresh to see where it is now.');
  const pickup = order.deliveryMode === 'pickup';
  const since = Math.max(
    order.history.findLast((h) => h.status === 'ready')?.at.getTime() ?? 0,
    order.scheduledFor?.getTime() ?? 0,
  );
  if (pickup && reason === 'no_answer' && Date.now() - since < WAIT_TO_COLLECT)
    throw new ApiError(409, 'TOO_SOON', 'Give them an hour to come. Call them if you can’t wait.');
  const closed = await closeOrder(
    { $and: [scope, BY_THE_SHOP] },
    [order.status],
    'cancelled',
    by,
    pickup ? 'This order wasn’t collected' : 'The shop couldn’t deliver this order',
    session,
    { failReason: reason },
  );
  await noteOrder(order.id, 'not_delivered', { value: reason }, session);
  if (order.idAge)
    await noted(
      'not_handed_over',
      { businessId: order.businessId, orderId: order.id, by, detail: reason },
      session,
    );
  return closed;
}

/** An M-Pesa order stays out of sight until Safaricom has confirmed the money. */
export const VISIBLE = {
  $or: [
    { paymentMethod: 'cash' as const },
    { paymentStatus: { $in: ['paid' as const, 'refunded' as const] } },
  ],
};

export const toBusiness = async (
  b: BusinessDoc,
  staffRole: StaffRole,
): Promise<z.input<typeof businessResponse>> => ({
  id: String(b.id),
  name: b.name,
  category: b.category,
  subcategories: b.subcategories,
  estate: b.estate,
  landmark: b.landmark,
  open: b.open,
  hours: hoursForShop(b, await configAt('opening')),
  opensAt: b.opensAt,
  closesAt: b.closesAt,
  status: b.status,
  phone: b.phone ?? null,
  till: `${b.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${b.till}`,
  minOrder: b.minOrder,
  deliveryModes: b.deliveryModes,
  cover: photo(b.cover),
  ...serviceOf(b),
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
    summary: 'Every open order, and the latest that are over',
    use: requireStaff('orders'),
    response: businessOrdersResponse,
    handler: async (_input, req) => {
      const mine = { businessId: staffOf(req).businessId, ...VISIBLE };
      const latest = (status: object, most: number) =>
        Order.find({ ...mine, status })
          .sort({ createdAt: -1 })
          .limit(most);
      // Work still to do is never left out, however old: an order for next week waits behind hundreds of newer ones.
      const [open, done] = await Promise.all([
        latest({ $nin: CLOSED_ORDER_STATUSES }, 1000),
        latest({ $in: CLOSED_ORDER_STATUSES }, 100),
      ]);
      const orders = [...open, ...done].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const customers = await Account.find({ id: { $in: orders.map((o) => o.customerId) } });
      return {
        orders: orders.map((o) =>
          summary(
            o,
            customers.find((c) => c.id === o.customerId),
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
        id: params.id,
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
      const by = auth(req).account.id;
      const scope = { id: params.id, businessId, ...VISIBLE };
      const from = BUSINESS_ORDER_MOVES[body.status];
      if (body.status === 'delivered') {
        // Only an order that the shop itself hands over. Nobody may try PINs on a KIOSK rider's delivery here.
        const waiting = await Order.findOne({ ...scope, status: { $in: from }, ...BY_THE_SHOP });
        if (waiting) {
          await checkHandover(waiting, body.idChecked);
          if (!body.pin && !body.photo)
            throw new ApiError(
              400,
              'PIN_NEEDED',
              'Enter the customer’s 4-digit PIN, or take a photo if they can’t give it. If KIOSK doesn’t ask for it, update the app.',
            );
          await checkProof(
            deps,
            waiting.id,
            body.pin ? { how: 'pin', pin: body.pin } : { how: 'photo', key: body.photo! },
            by,
          );
        }
      }
      const order = await transaction(async (session) => {
        switch (body.status) {
          case 'rejected':
          case 'cancelled':
            return closeOrder(scope, from, body.status, by, body.reason, session);
          case 'failed':
            return notHandedOver(scope, body.failReason, by, session);
          case 'ready': {
            // A customer who chose pickup can't be sent a rider, and one who paid for delivery must get it.
            const pickup = body.deliveryMode === 'pickup';
            const wrong = await Order.exists(
              {
                ...scope,
                deliveryMode: pickup ? { $ne: 'pickup' } : 'pickup',
              },
              { session },
            );
            if (wrong)
              throw new ApiError(
                409,
                'WRONG_MODE',
                pickup ? 'The customer paid for delivery.' : 'The customer is collecting this order.',
              );
            const ready = await moveOrder(scope, from, 'ready', session, {
              deliveryMode: body.deliveryMode,
            });
            await checkAnswered(ready.id, session);
            if (body.deliveryMode === 'kiosk_rider') await dispatch(ready, session);
            return ready;
          }
          case 'on_the_way':
            if (
              body.staffId &&
              !(await Staff.exists({ id: body.staffId, businessId, active: true }, { session }))
            )
              throw notFound('That person doesn’t work here.');
            return moveOrder(
              scope,
              from,
              'on_the_way',
              session,
              { carrierId: body.staffId },
              { deliveryMode: 'own_staff' },
            );
          case 'delivered': {
            // KIOSK riders finish their own deliveries.
            if (!body.pin && body.photo) await spendProof(body.photo, session);
            await noteOrder(params.id, body.pin ? 'pin_right' : 'photo', {}, session);
            const done = await completeOrder(scope, from, by, session, { $and: [BY_THE_SHOP] });
            if (!body.pin && body.photo)
              await Order.updateOne(
                { id: done.id },
                {
                  $set: { proofPhotoKey: body.photo },
                  $addToSet: {
                    flags: {
                      $each: ['photo_proof', ...(done.paymentMethod === 'cash' ? ['cash_without_pin'] : [])],
                    },
                  },
                },
                { session },
              );
            return done;
          }
          default:
            return moveOrder(scope, from, body.status, session);
        }
      });
      orderChanged(deps, order.id);
      return detail(order);
    },
  });

  const missing = {
    ...common,
    method: 'post',
    use: requireStaff('orders'),
    response: businessOrder,
  } as const;
  const inShop = (req: Request, id: string) => ({ id, businessId: staffOf(req).businessId, ...VISIBLE });
  api.route({
    ...missing,
    path: '/v1/business/orders/:id/shortages',
    summary: 'Say that something isn’t in stock, and offer something else. The customer decides.',
    params: z.object({ id: objectId }),
    body: shortageBody,
    handler: async ({ params, body }, req) => {
      const order = await askAbout(deps, inShop(req, params.id), body, auth(req).account.id);
      return detail(order);
    },
  });
  api.route({
    ...missing,
    path: '/v1/business/orders/:id/shortages/:shortageId/withdraw',
    summary: 'It was in stock after all',
    params: z.object({ id: objectId, shortageId: objectId }),
    handler: async ({ params }, req) => detail(await takeBack(inShop(req, params.id), params.shortageId)),
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/carriers',
    summary: 'Who in the shop can take an order out',
    use: requireStaff('orders'),
    response: carriersResponse,
    handler: async (_input, req) => {
      const staff = await Staff.find({ businessId: staffOf(req).businessId, active: true });
      const people = await Account.find({ id: { $in: staff.map((s) => s.accountId) } }).select('name');
      return {
        staff: staff.map((s) => ({
          id: s.id,
          name: people.find((p) => p.id === s.accountId)?.name || 'Hasn’t signed in yet',
          you: s.accountId === auth(req).account.id,
        })),
      };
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
    handler: async ({ body }, req) =>
      answer(
        req,
        body.open
          ? reopenShop(staffOf(req).businessId, {}, me(req))
          : pauseShop(staffOf(req).businessId, { kind: 'closed', note: '' }, me(req)),
      ),
  });

  const me = (req: Request) => ({ by: auth(req).account.id, byKind: 'business' as const });
  const answer = async (req: Request, changed: Promise<BusinessDoc>) =>
    toBusiness(await changed, staffOf(req).staffRole);
  api.route({
    ...common,
    method: 'put',
    path: '/v1/business/hours',
    summary: 'Set the week, special days, and whether to take orders for later',
    use: requireStaff('profile'),
    body: setHoursBody,
    response: businessResponse,
    handler: async ({ body }, req) => answer(req, setHours(staffOf(req).businessId, body, me(req))),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/pause',
    summary: 'Stop new orders for a while. Orders already placed carry on.',
    use: requireStaff('profile'),
    body: pauseBody,
    response: businessResponse,
    handler: async ({ body }, req) => answer(req, pauseShop(staffOf(req).businessId, body, me(req))),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/reopen',
    summary: 'Take orders again, or open outside the usual hours for a while',
    use: requireStaff('profile'),
    body: reopenBody,
    response: businessResponse,
    handler: async ({ body }, req) => answer(req, reopenShop(staffOf(req).businessId, body, me(req))),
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
      const stock = await transaction((session) =>
        moveStock(
          {
            ...body,
            productId: params.id,
            businessId: staffOf(req).businessId,
            by: auth(req).account.id,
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
      const moves = await StockMove.find({ businessId }).sort({ createdAt: -1, id: -1 }).limit(100);
      const [products, people, staff] = await Promise.all([
        Product.find({ id: { $in: moves.map((m) => m.productId) } }).select('name'),
        Account.find({ id: { $in: moves.map((m) => m.by) } }).select('name'),
        Staff.distinct('accountId', { businessId }),
      ]);
      return {
        moves: moves.map((m) => ({
          id: String(m.id),
          ...(products.some((p) => p.id === m.productId) && { productId: String(m.productId) }),
          product: `${products.find((p) => p.id === m.productId)?.name ?? 'Removed product'}${m.variant ? `, ${m.variant}` : ''}`,
          change: m.change,
          balance: m.balance,
          reason: m.reason,
          // Someone working on inventory doesn't need to see which customer ordered.
          by: staff.some((id) => id === m.by)
            ? (people.find((p) => p.id === m.by)?.name ?? 'Staff')
            : 'Customer order',
          at: m.createdAt.toISOString(),
        })),
      };
    },
  });
}

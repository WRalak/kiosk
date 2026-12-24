import { formatMoney } from '@kiosk/utilities';
import { CLOSED_ORDER_STATUSES } from '@kiosk/shared-types';
import {
  nearQuery,
  addressBody,
  addressesResponse,
  businessesResponse,
  createOrderBody,
  customerOrder,
  customerOrdersQuery,
  customerOrdersResponse,
  objectId,
  okResponse,
  quoteBody,
  quoteResponse,
  rateOrderBody,
  refundBody,
  refundsResponse,
  type address,
} from '@kiosk/validation';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Address, Favourite } from '../models/commerce';
import { Account } from '../models/identity';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { Refund, Ticket } from '../models/payments';
import { photo, toCards } from '../services/catalog';
import { configAt } from '../services/config';
import { refundable } from '../services/settle';
import { orderArrived, orderChanged } from '../services/events';
import { closeOrder, deliveryPin, isClosed, placeOrder, quote } from '../services/orders';
import { zoneNamed } from '../services/zones';
import { toItems, toOrderAddress } from './order-view';

type AddressDoc = InstanceType<typeof Address>;
const toAddress = (a: AddressDoc): z.input<typeof address> => ({
  id: String(a._id),
  label: a.label,
  estate: a.estate,
  landmark: a.landmark,
  building: a.building,
  city: a.city ?? null,
  region: a.region ?? null,
  street: a.street ?? null,
  house: a.house ?? null,
  directions: a.directions ?? null,
  phone: a.phone ?? null,
  hasLocation: Boolean(a.location),
});

async function toCustomerOrder(deps: Deps, o: OrderDoc): Promise<z.input<typeof customerOrder>> {
  const [business, rider] = await Promise.all([
    Business.findById(o.businessId).orFail(),
    o.riderId ? Rider.findById(o.riderId) : null,
  ]);
  const riderAccount = rider && !isClosed(o.status) ? await Account.findById(rider.accountId) : null;
  return {
    id: String(o._id),
    number: o.number,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    serviceFee: o.serviceFee,
    credit: o.credit,
    discount: o.discount,
    total: o.total,
    itemCount: o.items.reduce((n, i) => n + i.qty, 0),
    firstItem: o.items[0]?.name ?? '',
    items: toItems(o),
    placedAt: o.createdAt.toISOString(),
    scheduledFor: o.scheduledFor?.toISOString() ?? null,
    business: {
      id: String(business._id),
      name: business.name,
      category: business.category,
      cover: photo(business.cover),
      estate: business.estate,
      landmark: business.landmark,
      phone: business.phone ?? null,
    },
    address: toOrderAddress(o),
    instructions: o.instructions ?? null,
    deliveryMode: o.deliveryMode ?? null,
    deliveryPin: o.deliveryMode === 'pickup' || isClosed(o.status) ? null : deliveryPin(deps, o._id),
    rider:
      rider && riderAccount
        ? {
            name: riderAccount.name,
            phone: riderAccount.phone,
            vehicle: rider.vehicle,
            plate: rider.plate ?? null,
            rating: rider.rating ?? null,
          }
        : null,
    history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
    reason: o.closeReason ?? null,
    rating: o.rating ?? null,
    canCancel: o.status === 'pending',
  };
}

/** Every query is scoped to the signed-in customer. */
export function customerRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = { tag: 'Customer', security: 'session', use: requireRole('customer') } as const;
  const id = z.object({ id: objectId });
  const own = async (orderId: string, accountId: Types.ObjectId) => {
    const order = await Order.findOne({ _id: orderId, customerId: accountId });
    if (!order) throw notFound('Order not found.');
    return order;
  };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/quote',
    summary: 'Price a basket',
    body: quoteBody,
    response: quoteResponse,
    handler: async ({ body }, req) => {
      const { business, price, surge, km, checkout, credit } = await quote(deps, auth(req).account, body);
      return {
        subtotal: price.subtotal,
        deliveryFee: price.deliveryFee,
        serviceFee: price.serviceFee,
        credit: price.credit,
        discount: price.discount,
        total: price.total,
        surge,
        distanceKm: km ?? null,
        creditAvailable: credit,
        cashAllowed:
          checkout.cashOnDelivery && (!checkout.cashMaxOrder || price.total <= checkout.cashMaxOrder),
        code: body.code ?? null,
        codeDiscount: price.codeDiscount,
        minOrder: Math.max(business.minOrder, checkout.minimumOrder),
        items: price.lines.map((l) => ({
          productId: String(l.product._id),
          unitPrice: l.unitPrice,
          lineTotal: l.unitPrice * l.qty,
        })),
      };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders',
    summary: 'Place an order',
    status: 201,
    body: createOrderBody,
    response: customerOrder,
    handler: async ({ body }, req) => {
      const order = await placeOrder(deps, auth(req).account, body);
      if (order.paymentMethod === 'cash' || order.paymentStatus === 'paid') orderArrived(deps, order);
      return toCustomerOrder(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/orders',
    summary: 'Active or past orders',
    query: customerOrdersQuery,
    response: customerOrdersResponse,
    handler: async ({ query }, req) => {
      const status = { [query.view === 'active' ? '$nin' : '$in']: CLOSED_ORDER_STATUSES };
      const orders = await Order.find({ customerId: auth(req).account._id, status })
        .sort({ createdAt: -1 })
        .limit(100);
      const businesses = await Business.find({ _id: { $in: orders.map((o) => o.businessId) } });
      return {
        orders: orders.map((o) => {
          const b = businesses.find((x) => x._id.equals(o.businessId))!;
          return {
            id: String(o._id),
            number: o.number,
            status: o.status,
            paymentStatus: o.paymentStatus,
            total: o.total,
            itemCount: o.items.reduce((n, i) => n + i.qty, 0),
            firstItem: o.items[0]?.name ?? '',
            placedAt: o.createdAt.toISOString(),
            business: { id: String(b._id), name: b.name, category: b.category, cover: photo(b.cover) },
          };
        }),
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/orders/:id',
    summary: 'One order, with its delivery PIN',
    params: id,
    response: customerOrder,
    handler: async ({ params }, req) => toCustomerOrder(deps, await own(params.id, auth(req).account._id)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/:id/cancel',
    summary: 'Cancel before the business accepts',
    params: id,
    response: customerOrder,
    handler: async ({ params }, req) => {
      const customerId = auth(req).account._id;
      const order = await mongoose.connection.transaction((session) =>
        closeOrder(
          { _id: params.id, customerId },
          ['pending'],
          'cancelled',
          customerId,
          'Cancelled by customer',
          session,
        ),
      );
      orderChanged(deps, order._id);
      return toCustomerOrder(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/:id/rating',
    summary: 'Rate a delivered order, once',
    params: id,
    body: rateOrderBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const { businessId } = await own(params.id, auth(req).account._id);
      await mongoose.connection.transaction(async (session) => {
        const rated = await Order.updateOne(
          { _id: params.id, status: 'delivered', rating: { $exists: false } },
          { $set: { rating: body.rating, ratedAt: new Date() } },
          { session },
        );
        if (rated.modifiedCount !== 1)
          throw new ApiError(409, 'CANT_RATE', 'You can rate a delivered order once.');
        const count = { $ifNull: ['$ratingCount', 0] };
        await Business.updateOne(
          { _id: businessId },
          [
            {
              $set: {
                rating: {
                  $divide: [
                    { $add: [{ $multiply: [{ $ifNull: ['$rating', 0] }, count] }, body.rating] },
                    { $add: [count, 1] },
                  ],
                },
                ratingCount: { $add: [count, 1] },
              },
            },
          ],
          { session, updatePipeline: true },
        );
      });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/addresses',
    summary: 'Saved addresses',
    response: addressesResponse,
    handler: async (_input, req) => ({
      addresses: (await Address.find({ accountId: auth(req).account._id }).sort({ createdAt: 1 })).map(
        toAddress,
      ),
    }),
  });

  /** City and region come from the zone, never from the app. */
  const placeOf = async (estate: string) => {
    const { city, region } = await zoneNamed(estate);
    return { city, region };
  };
  const locationOf = (l: { lng: number; lat: number } | undefined) =>
    l && { type: 'Point' as const, coordinates: [l.lng, l.lat] };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/addresses',
    summary: 'Save an address',
    status: 201,
    body: addressBody,
    response: addressesResponse.shape.addresses.element,
    handler: async ({ body }, req) => {
      const accountId = auth(req).account._id;
      if ((await Address.countDocuments({ accountId })) >= 20)
        throw new ApiError(409, 'TOO_MANY', 'You can save up to 20 addresses.');
      return toAddress(
        await Address.create({
          ...body,
          ...(await placeOf(body.estate)),
          accountId,
          location: locationOf(body.location),
        }),
      );
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/customer/addresses/:id',
    summary: 'Change an address',
    params: id,
    body: addressBody,
    response: addressesResponse.shape.addresses.element,
    handler: async ({ params, body }, req) => {
      const { location, ...given } = body;
      const details = { ...given, ...(await placeOf(body.estate)) };
      const updated = await Address.findOneAndUpdate(
        { _id: params.id, accountId: auth(req).account._id },
        location
          ? { $set: { ...details, location: locationOf(location) } }
          : { $set: details, $unset: { location: 1 } },
        { returnDocument: 'after' },
      );
      if (!updated) throw notFound('Address not found.');
      return toAddress(updated);
    },
  });

  api.route({
    ...common,
    method: 'delete',
    path: '/v1/customer/addresses/:id',
    summary: 'Remove an address',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await Address.deleteOne({ _id: params.id, accountId: auth(req).account._id });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/favourites',
    summary: 'Saved businesses',
    query: nearQuery,
    response: businessesResponse,
    handler: async ({ query }, req) => {
      const saved = await Favourite.find({ accountId: auth(req).account._id });
      const businesses = await Business.find({
        _id: { $in: saved.map((f) => f.businessId) },
        status: 'active',
      });
      const cards = await toCards(businesses, query.near);
      return { businesses: cards, total: cards.length, nextPage: null };
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/customer/favourites/:id',
    summary: 'Save a business',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      if (!(await Business.exists({ _id: params.id, status: 'active' })))
        throw notFound('Business not found.');
      const key = { accountId: auth(req).account._id, businessId: params.id };
      await Favourite.updateOne(key, { $setOnInsert: key }, { upsert: true });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'delete',
    path: '/v1/customer/favourites/:id',
    summary: 'Remove a saved business',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await Favourite.deleteOne({ accountId: auth(req).account._id, businessId: params.id });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/refunds',
    summary: 'Ask for a refund, or report a problem without an amount',
    status: 201,
    body: refundBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const accountId = auth(req).account._id;
      const order = await own(body.orderId, accountId);
      if (!body.amount) {
        await Ticket.create({ accountId, orderId: order._id, message: body.reason });
        return { ok: true as const };
      }
      const amount = body.amount;
      const rules = await configAt('refunds');
      if (order.status !== 'delivered')
        throw new ApiError(409, 'NOT_DELIVERED', 'You can ask for money back once the order has arrived.');
      const deliveredAt = order.deliveredAt ?? order.updatedAt;
      if (Date.now() - deliveredAt.getTime() > rules.windowDays * 86_400_000)
        throw new ApiError(409, 'TOO_LATE', `Refunds can be asked for within ${rules.windowDays} days.`);
      await mongoose.connection.transaction(async (session) => {
        // Counting on the order makes two requests at once take turns, so together they can't pass the total.
        const paid = await Order.updateOne(
          { _id: order._id, paymentStatus: 'paid' },
          { $inc: { refundRequests: 1 } },
          { session },
        );
        if (!paid.matchedCount) throw new ApiError(409, 'NOT_PAID', 'This order hasn’t been paid.');
        const left = await refundable(order, rules.serviceFeeRefundable, session);
        if (amount > left)
          throw new ApiError(
            409,
            'TOO_MUCH',
            left > 0
              ? `You can ask for up to ${formatMoney(left)}.`
              : 'A refund for this order is already in progress.',
          );
        await Refund.create([{ orderId: order._id, amount, reason: body.reason }], { session });
      });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/refunds',
    summary: 'Refund requests and reported problems',
    response: refundsResponse,
    handler: async (_input, req) => {
      const accountId = auth(req).account._id;
      const orders = await Order.find({ customerId: accountId }).select('number');
      const number = new Map(orders.map((o) => [String(o._id), o.number]));
      const [refunds, tickets] = await Promise.all([
        Refund.find({ orderId: { $in: orders.map((o) => o._id) } }),
        Ticket.find({ accountId, orderId: { $exists: true } }),
      ]);
      const rows = [
        ...refunds.map((r) => ({ r, amount: r.amount as number | null, reason: r.reason })),
        ...tickets.map((r) => ({ r, amount: null, reason: r.message })),
      ];
      return {
        refunds: rows
          .sort((a, b) => b.r.createdAt.getTime() - a.r.createdAt.getTime())
          .map(({ r, amount, reason }) => ({
            id: String(r._id),
            orderNumber: number.get(String(r.orderId)) ?? '',
            amount,
            reason,
            status: r.status,
            at: r.createdAt.toISOString(),
          })),
      };
    },
  });
}

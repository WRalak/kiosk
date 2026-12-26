import { sql } from 'drizzle-orm';
import { CLOSED_ORDER_STATUSES, OTP_RESEND_SECONDS } from '@kiosk/shared-types';
import {
  receiptResponse,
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
  changeRecipientBody,
  confirmCodeResponse,
  rateOrderBody,
  recipient,
  recipientBody,
  recipientsResponse,
  refundBody,
  refundsResponse,
  shortageAnswerBody,
  type address,
  type orderRecipient,
  type RecipientBody,
} from '@kiosk/validation';
import { z } from 'zod';
import type { DocOf } from '../database/model';
import { transaction } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Address, Favourite } from '../models/commerce';
import { Account } from '../models/identity';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { Recipient, RecipientNotice, type RecipientDoc } from '../models/recipients';
import { Refund, Ticket } from '../models/payments';
import { carrierOf } from './business';
import { windowsText } from '@kiosk/utilities';
import { callerOf } from '../middleware/device';
import { configAt } from '../services/config';
import { canChangeRecipient, changeRecipient, saidBy } from '../services/recipient-orders';
import { checkRecipientRules, linkOf, sendConfirmCode } from '../services/recipients';
import { restrictedNow, shopsShown } from '../services/restricted';
import { photo, toCards } from '../services/catalog';
import { receiptOf } from '../services/receipt';
import { askRefund } from '../services/settle';
import { answer } from '../services/shortage-steps';
import { toShortages } from '../services/shortages';
import { orderArrived, orderChanged } from '../services/events';
import { closeOrder, deliveryPin, isClosed, NOT_THE_SHOP, placeOrder, quote } from '../services/orders';
import { zoneNamed } from '../services/zones';
import { toItems, toOrderAddress } from './order-view';

type AddressDoc = DocOf<typeof Address>;
const toAddress = (a: AddressDoc): z.input<typeof address> => ({
  id: String(a.id),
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
  location: a.location ? { lng: a.location.coordinates[0]!, lat: a.location.coordinates[1]! } : null,
});

const toRecipient = (r: RecipientDoc): z.input<typeof recipient> => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  altPhone: r.altPhone ?? null,
  estate: r.estate,
  city: r.city ?? null,
  region: r.region ?? null,
  landmark: r.landmark,
  street: r.street ?? null,
  building: r.building,
  house: r.house ?? null,
  directions: r.directions ?? null,
  location: r.location ? { lng: r.location.coordinates[0]!, lat: r.location.coordinates[1]! } : null,
  keep: r.keep,
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
});

/** Null for an ordinary order, and once the buyer's data has been removed. */
async function recipientOf(deps: Deps, o: OrderDoc): Promise<z.input<typeof orderRecipient> | null> {
  const to = o.recipient;
  if (!to?.name || !to.phone) return null;
  const notices = await RecipientNotice.find({ orderId: o.id, version: to.version! }).sort({ at: 1 });
  return {
    name: to.name,
    phone: to.phone,
    altPhone: to.altPhone ?? null,
    gift: to.gift ?? false,
    message: to.message ?? null,
    showSender: to.showSender ?? true,
    link: isClosed(o.status) ? null : linkOf(deps, o),
    notices: notices.map((n) => ({ kind: n.kind, sent: n.sent, at: n.at.toISOString() })),
    said: saidBy(o),
    canChange: canChangeRecipient(o),
    changeNeedsCode: o.status !== 'pending',
  };
}

async function toCustomerOrder(deps: Deps, o: OrderDoc): Promise<z.input<typeof customerOrder>> {
  const [business, rider] = await Promise.all([
    Business.findById(o.businessId).orFail(),
    o.riderId ? Rider.findById(o.riderId) : null,
  ]);
  const carrier = await carrierOf(o);
  const riderAccount = rider && !isClosed(o.status) ? await Account.findById(rider.accountId) : null;
  return {
    id: String(o.id),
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
      id: String(business.id),
      name: business.name,
      category: business.category,
      cover: photo(business.cover),
      estate: business.estate,
      landmark: business.landmark,
      phone: business.phone ?? null,
      returnsPolicy: business.returnsPolicy ?? null,
    },
    address: toOrderAddress(o),
    instructions: o.instructions ?? null,
    deliveryMode: o.deliveryMode ?? null,
    deliveryPin: isClosed(o.status) ? null : deliveryPin(deps, o),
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
    carrier: carrier ? carrier.split(' ')[0]! : null,
    idAge: o.idAge ?? null,
    history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
    reason: o.closeReason ?? null,
    rating: o.rating ?? null,
    forRider: o.riderId ? { rating: o.riderRating ?? null } : null,
    ...(await toShortages(o.id)),
    canCancel: o.status === 'pending',
    recipientName: o.recipient?.name ?? null,
    recipient: await recipientOf(deps, o),
  };
}

/** Every query is scoped to the signed-in customer. */
export function customerRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = { tag: 'Customer', security: 'session', use: requireRole('customer') } as const;
  const id = z.object({ id: objectId });
  const own = async (orderId: string, accountId: string) => {
    const order = await Order.findOne({ id: orderId, customerId: accountId });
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
      const { business, price, surge, km, checkout, credit, restricted, makeDays, cashOffered } = await quote(
        deps,
        auth(req).account,
        body,
      );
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
          cashOffered &&
          checkout.cashOnDelivery &&
          (!checkout.cashMaxOrder || price.total <= checkout.cashMaxOrder),
        code: body.code ?? null,
        codeDiscount: price.codeDiscount,
        minOrder: Math.max(business.minOrder, checkout.minimumOrder),
        makeDays: makeDays || null,
        restricted: restricted
          ? {
              minimumAge: restricted.config.minimumAge,
              terms: restricted.config.terms,
              version: restricted.version,
              hours: windowsText(restricted.hours),
            }
          : null,
        items: price.lines.map((l) => ({
          productId: String(l.product.id),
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
      const order = await placeOrder(deps, auth(req).account, body, callerOf(req, auth(req).account.phone));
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
      const orders = await Order.find({ customerId: auth(req).account.id, status })
        .sort({ createdAt: -1 })
        .limit(100);
      const businesses = await Business.find({ id: { $in: orders.map((o) => o.businessId) } });
      return {
        orders: orders.map((o) => {
          const b = businesses.find((x) => x.id === o.businessId)!;
          return {
            id: String(o.id),
            number: o.number,
            status: o.status,
            paymentStatus: o.paymentStatus,
            total: o.total,
            itemCount: o.items.reduce((n, i) => n + i.qty, 0),
            firstItem: o.items[0]?.name ?? '',
            placedAt: o.createdAt.toISOString(),
            business: { id: String(b.id), name: b.name, category: b.category, cover: photo(b.cover) },
            recipientName: o.recipient?.name ?? null,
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
    handler: async ({ params }, req) => toCustomerOrder(deps, await own(params.id, auth(req).account.id)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/:id/cancel',
    summary: 'Cancel before the business accepts',
    params: id,
    response: customerOrder,
    handler: async ({ params }, req) => {
      const customerId = auth(req).account.id;
      const order = await transaction((session) =>
        closeOrder(
          { id: params.id, customerId },
          ['pending'],
          'cancelled',
          customerId,
          NOT_THE_SHOP.customer,
          session,
        ),
      );
      orderChanged(deps, order.id);
      return toCustomerOrder(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/:id/rating',
    summary: 'Rate the shop, the rider or both, once each',
    params: id,
    body: rateOrderBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const { businessId, riderId } = await own(params.id, auth(req).account.id);
      await transaction(async (session) => {
        /** The average moves by one more answer. Every one counts once. */
        const counted = (stars: number) => ({
          $set: {
            rating: sql`(coalesce(rating, 0) * rating_count + ${stars}) / (rating_count + 1.0)`,
            ratingCount: sql`rating_count + 1`,
          },
        });
        const give = async (which: 'rating' | 'riderRating', stars: number, set: object = {}) => {
          const given = await Order.updateOne(
            { id: params.id, status: 'delivered', [which]: { $exists: false } },
            { $set: { [which]: stars, ...set } },
            { session },
          );
          if (given.matchedCount !== 1)
            throw new ApiError(409, 'CANT_RATE', 'You can rate a delivered order once.');
        };
        if (body.rating) {
          await give('rating', body.rating, { ratedAt: new Date() });
          await Business.updateOne({ id: businessId }, counted(body.rating), { session });
        }
        if (body.rider) {
          if (!riderId) throw new ApiError(409, 'NO_RIDER', 'No KIOSK rider brought this order.');
          await give('riderRating', body.rider);
          await Rider.updateOne({ id: riderId }, counted(body.rider), { session });
        }
      });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/orders/:id/shortages/:shortageId',
    summary: 'Decide about something the shop doesn’t have: leave it out, take what it offers, or cancel',
    params: z.object({ id: objectId, shortageId: objectId }),
    body: shortageAnswerBody,
    response: customerOrder,
    handler: async ({ params, body }, req) => {
      const mine = { id: params.id, customerId: auth(req).account.id };
      const order = await answer(deps, mine, params.shortageId, body.answer);
      if (body.answer === 'cancelled') orderChanged(deps, order.id);
      return toCustomerOrder(deps, order);
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/addresses',
    summary: 'Saved addresses',
    response: addressesResponse,
    handler: async (_input, req) => ({
      addresses: (await Address.find({ accountId: auth(req).account.id }).sort({ createdAt: 1 })).map(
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
      const accountId = auth(req).account.id;
      if ((await Address.count({ accountId })) >= 20)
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
        { id: params.id, accountId: auth(req).account.id },
        location
          ? { $set: { ...details, location: locationOf(location) } }
          : { $set: details, $unset: { location: 1 } },
        {},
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
      await Address.deleteOne({ id: params.id, accountId: auth(req).account.id });
      return { ok: true as const };
    },
  });

  // ---- Other people ----
  const place = async ({ altPhone, location, ...rest }: RecipientBody) => ({
    ...rest,
    ...(await placeOf(rest.estate)),
    altPhone: altPhone || null,
    street: rest.street || null,
    house: rest.house || null,
    directions: rest.directions || null,
    location: locationOf(location) ?? null,
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/recipients',
    summary: 'People this customer orders for',
    response: recipientsResponse,
    handler: async (_input, req) => {
      const [config, people] = await Promise.all([
        configAt('recipients'),
        Recipient.find({ accountId: auth(req).account.id }).sort({ lastUsedAt: -1, createdAt: -1 }),
      ]);
      return { on: config.on, cash: config.cash, recipients: people.map(toRecipient) };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/recipients',
    summary: 'Add someone to order for',
    status: 201,
    body: recipientBody,
    response: recipient,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      checkRecipientRules(await configAt('recipients'), account, body);
      if ((await Recipient.count({ accountId: account.id })) >= 50)
        throw new ApiError(409, 'TOO_MANY', 'You can save up to 50 people. Remove one first.');
      const { location, ...rest } = await place(body);
      return toRecipient(
        await Recipient.create({
          ...rest,
          altPhone: rest.altPhone ?? undefined,
          street: rest.street ?? undefined,
          house: rest.house ?? undefined,
          directions: rest.directions ?? undefined,
          location: location ?? undefined,
          accountId: account.id,
        }),
      );
    },
  });
  api.route({
    ...common,
    method: 'put',
    path: '/v1/customer/recipients/:id',
    summary: 'Change a saved person. Orders already placed keep what they had.',
    params: id,
    body: recipientBody,
    response: recipient,
    handler: async ({ params, body }, req) => {
      const { account } = auth(req);
      checkRecipientRules(await configAt('recipients'), account, body);
      const saved = await Recipient.findOneAndUpdate(
        { id: params.id, accountId: account.id },
        { $set: await place(body) },
        {},
      );
      if (!saved) throw notFound('Person not found.');
      return toRecipient(saved);
    },
  });
  api.route({
    ...common,
    method: 'delete',
    path: '/v1/customer/recipients/:id',
    summary: 'Remove a saved person',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await Recipient.deleteOne({ id: params.id, accountId: auth(req).account.id });
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/confirm-code',
    summary: 'Text a code to the customer’s own phone, to confirm something unusual',
    response: confirmCodeResponse,
    handler: async (_input, req) => {
      const { account } = auth(req);
      await sendConfirmCode(deps, account, callerOf(req, account.phone));
      return { phone: account.phone, resendAfter: OTP_RESEND_SECONDS };
    },
  });
  api.route({
    ...common,
    method: 'put',
    path: '/v1/customer/orders/:id/recipient',
    summary: 'Correct who receives an order or how to find them, until it is packed',
    params: id,
    body: changeRecipientBody,
    response: customerOrder,
    handler: async ({ params, body }, req) => {
      const { account } = auth(req);
      return toCustomerOrder(
        deps,
        await changeRecipient(deps, account, params.id, body, callerOf(req, account.phone)),
      );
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
      const saved = await Favourite.find({ accountId: auth(req).account.id });
      const businesses = await Business.find({
        id: { $in: saved.map((f) => f.businessId) },
        status: 'active',
        ...shopsShown(await restrictedNow()),
      });
      const cards = await toCards(businesses, query.near, query.to);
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
      if (!(await Business.exists({ id: params.id, status: 'active' })))
        throw notFound('Business not found.');
      const key = { accountId: auth(req).account.id, businessId: params.id };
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
      await Favourite.deleteOne({ accountId: auth(req).account.id, businessId: params.id });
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
      const accountId = auth(req).account.id;
      const order = await own(body.orderId, accountId);
      if (!body.amount) {
        await Ticket.create({ accountId, orderId: order.id, message: body.reason });
        return { ok: true as const };
      }
      const amount = body.amount;
      await transaction(await askRefund(order, amount, body.reason));
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/orders/:id/receipt',
    summary: 'What was bought and what was paid, once the server has confirmed it',
    params: z.object({ id: objectId }),
    response: receiptResponse,
    handler: async ({ params }, req) => receiptOf(await own(params.id, auth(req).account.id)),
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/refunds',
    summary: 'Refund requests and reported problems',
    response: refundsResponse,
    handler: async (_input, req) => {
      const accountId = auth(req).account.id;
      const orders = await Order.find({ customerId: accountId }).select('number');
      const number = new Map(orders.map((o) => [String(o.id), o.number]));
      const [refunds, tickets] = await Promise.all([
        Refund.find({ orderId: { $in: orders.map((o) => o.id) } }),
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
            id: String(r.id),
            ...(number.has(String(r.orderId)) && { orderId: String(r.orderId) }),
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

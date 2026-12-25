import { sql } from 'drizzle-orm';
import { promotions } from '../models/commerce';
import {
  CLOSED_ORDER_STATUSES,
  PAYMENT_LABELS,
  type PaymentMethod,
  type OrderStatus,
} from '@kiosk/shared-types';
import { deliveryPrice, distanceKm, serviceFee, isWithinHours, formatMoney } from '@kiosk/utilities';
import type { Basket, ConfigOf, CreateOrder } from '@kiosk/validation';
import { isDuplicate, newId, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Address, Counter, Promotion, PromotionUse, Zone } from '../models/commerce';
import type { AccountDoc } from '../models/identity';
import { Business, Order, Product, type BusinessDoc, type OrderDoc } from '../models/marketplace';
import { orders } from '../models/marketplace';
import { Refund } from '../models/payments';
import { assessDelivery, closeSubsidy, openBudget, reserveSubsidy } from './margin';
import { stopped } from './accounts';
import { paymentMethods } from './countries';
import { commissionFor, configAt } from './config';
import { priceLines, priceOrder, type Price } from './pricing';
import { moveCredit } from './rewards';
import { settleOrder } from './settle';
import { centreOf } from './zones';
import { moveStock } from './stock';

const NOT_COUNTED = ['cancelled', 'rejected'] as const;

/** A store-review sign-in. Its orders never touch real businesses or real money. */
export const isReviewer = (deps: Deps, phone: string) =>
  deps.env.REVIEW_LOGINS.some((r) => r.phone === phone);

const itemsIn = (o: { items: { qty: number }[] }) => o.items.reduce((n, i) => n + i.qty, 0);

async function gather(
  deps: Deps,
  account: AccountDoc,
  basket: Basket & Partial<Pick<CreateOrder, 'paymentMethod' | 'scheduledFor'>>,
) {
  const delivery = basket.fulfilment === 'delivery';
  const addressId = delivery ? basket.addressId : undefined;
  const [business, products, offers, code, address, firstOrder] = await Promise.all([
    Business.findOne({
      id: basket.businessId,
      status: 'active',
      review: isReviewer(deps, account.phone),
    }),
    Product.find({ id: { $in: basket.items.map((i) => i.productId) }, businessId: basket.businessId }),
    Promotion.find({ businessId: basket.businessId, active: true, code: { $exists: false } }),
    basket.code && !stopped(account, 'promotions')
      ? Promotion.findOne({ code: basket.code, active: true })
      : null,
    addressId ? Address.findOne({ id: addressId, accountId: account.id }) : null,
    Order.exists({ customerId: account.id, status: { $nin: NOT_COUNTED } }).then((o) => !o),
  ]);
  if (!business) throw notFound('This business isn’t taking orders on KIOSK.');
  if (addressId && !address) throw notFound('Choose a delivery address.');

  const isFirstOrder =
    firstOrder &&
    !(
      code?.firstOrderOnly &&
      (await PromotionUse.exists({
        promotionId: code.id,
        phoneHash: deps.vault.hash('promo-phone', account.phone),
      }))
    );

  if (delivery && !business.deliveryModes.some((m) => m !== 'pickup'))
    throw new ApiError(409, 'PICKUP_ONLY', `${business.name} is pickup only.`);
  if (!delivery && !business.deliveryModes.includes('pickup'))
    throw new ApiError(409, 'NO_PICKUP', `${business.name} doesn’t offer pickup.`);

  const [fees, deliveryRules, checkout, rate, codeUses] = await Promise.all([
    configAt('serviceFee'),
    configAt('delivery'),
    configAt('checkout'),
    commissionFor(business),
    code?.perCustomer
      ? Order.count({
          customerId: account.id,
          'promotions.promotionId': code.id,
          status: { $nin: NOT_COUNTED },
        })
      : 0,
  ]);
  let deliveryFee = 0;
  let surge = 0;
  let km: number | undefined;
  if (delivery) {
    const zones = await Zone.find({
      estate: { $in: [business.estate, ...(address ? [address.estate] : [])] },
      active: true,
    });
    const from = zones.find((z) => z.estate === business.estate);
    if (!from || (address && !zones.some((z) => z.estate === address.estate)))
      throw new ApiError(409, 'NO_DELIVERY', 'KIOSK doesn’t deliver there at the moment.');
    const to = zones.find((z) => z.estate === address?.estate);
    const start = business.location?.coordinates ?? centreOf(from);
    // Without an address yet, show the price for a delivery close by.
    km = address ? distanceKm(start, address.location?.coordinates ?? centreOf(to!)) : 0;
    const charge = deliveryPrice(deliveryRules, {
      km,
      from: business.estate,
      to: address?.estate,
      zoneFee: from.deliveryFee,
    });
    if (!charge) throw new ApiError(409, 'TOO_FAR', `${business.name} is too far away to deliver there.`);
    deliveryFee = charge.fee;
    surge = charge.surge;
  }
  const itemTotal = priceLines(basket.items, products).reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  if (deliveryFee && deliveryRules.freeOver && itemTotal >= deliveryRules.freeOver) {
    deliveryFee = 0;
    surge = 0;
  }
  const price = priceOrder({
    business,
    products,
    items: basket.items,
    offers,
    code,
    codeEntered: Boolean(basket.code),
    deliveryFee,
    serviceFee: serviceFee(fees, itemTotal),
    creditAvailable: basket.useCredit ? account.credit : 0,
    commissionPct: rate.pct,
    codeUses,
    estate: delivery ? address?.estate : undefined,
    isFirstOrder,
    now: new Date(),
  });
  // Only KIOSK's own riders cost KIOSK money. A business that always sends its own staff keeps the fee.
  const delivered =
    address && business.deliveryModes.includes('kiosk_rider')
      ? await assessDelivery({
          fee: price.deliveryFee,
          km: km!,
          items: itemsIn(basket),
          estate: address.estate,
          mpesa: basket.paymentMethod !== 'cash',
          at: basket.scheduledFor ? new Date(basket.scheduledFor) : new Date(),
          review: business.review,
        })
      : undefined;
  return { business, address, price, surge, km, checkout, rate, delivered };
}

export async function quote(deps: Deps, account: AccountDoc, basket: Basket) {
  const { business, price, surge, km, checkout } = await gather(deps, account, basket);
  return { business, price, surge, km, checkout, credit: account.credit };
}

/** The app only offers ways to pay that work here. This is for one that has just been switched off. */
export async function checkMethod(deps: Deps, method: PaymentMethod): Promise<void> {
  if (method !== 'cash' && !(await paymentMethods(deps)).includes(method))
    throw new ApiError(
      409,
      'METHOD_OFF',
      `${PAYMENT_LABELS[method]} isn’t available. Choose another way to pay.`,
    );
}

export async function checkCash(
  config: ConfigOf<'checkout'>,
  account: AccountDoc,
  total: number,
): Promise<void> {
  if (stopped(account, 'cash'))
    throw new ApiError(409, 'NO_CASH', 'Cash isn’t available on this account. Pay in the app.');
  if (!config.cashOnDelivery)
    throw new ApiError(409, 'NO_CASH', 'Cash on delivery isn’t available. Pay in the app.');
  if (config.cashMaxOrder && total > config.cashMaxOrder)
    throw new ApiError(
      409,
      'NO_CASH',
      `Orders over ${formatMoney(config.cashMaxOrder)} are paid in the app.`,
    );
  if (config.cashBlockAfterFails) {
    const failed = await Order.count({
      customerId: account.id,
      paymentMethod: 'cash',
      failReason: { $in: ['no_answer', 'refused', 'no_cash'] },
    });
    if (failed >= config.cashBlockAfterFails)
      throw new ApiError(409, 'NO_CASH', 'Earlier cash deliveries failed, so pay in the app this time.');
  }
}

function checkTiming(business: BusinessDoc, scheduledFor: Date | undefined): void {
  const now = Date.now();
  if (scheduledFor) {
    const wait = scheduledFor.getTime() - now;
    if (wait < 30 * 60_000 || wait > 7 * 86_400_000)
      throw new ApiError(400, 'BAD_TIME', 'Choose a time between 30 minutes and 7 days from now.');
  }
  if (!business.open || !isWithinHours(business.opensAt, business.closesAt, scheduledFor ?? new Date(now)))
    throw new ApiError(
      409,
      'CLOSED',
      `${business.name} is closed${scheduledFor ? ' at that time' : ''}. It opens ${business.opensAt} to ${business.closesAt}.`,
    );
}

/** Reserves offers, so a budget or a first-order code can't be used twice at the same moment. */
async function reservePromotions(deps: Deps, price: Price, orderId: string, phone: string, session: Tx) {
  for (const { promotion, amount } of price.promotions) {
    const reserved = await Promotion.updateOne(
      {
        id: promotion.id,
        active: true,
        ...(promotion.budget != null && {
          $sql: sql`${promotions.spent} + ${amount} <= ${promotions.budget}`,
        }),
      },
      { $inc: { spent: amount, redemptions: 1 } },
      { session },
    );
    if (reserved.matchedCount !== 1)
      throw new ApiError(409, 'OFFER_ENDED', 'That offer has just ended. Check your basket.');
    if (promotion.firstOrderOnly)
      await PromotionUse.create(
        [{ promotionId: promotion.id, phoneHash: deps.vault.hash('promo-phone', phone), orderId }],
        { session },
      );
  }
}

/** Per-order PIN, derived from a secret so it can be shown to the customer while only its hash is stored. */
export function deliveryPin(deps: Deps, orderId: string): string {
  return String(deps.vault.number('delivery-pin', String(orderId)) % 10_000).padStart(4, '0');
}

export async function placeOrder(deps: Deps, account: AccountDoc, input: CreateOrder): Promise<OrderDoc> {
  const already = () => Order.findOne({ customerId: account.id, clientKey: input.clientKey });
  const existing = await already();
  if (existing) return existing;

  const { ordering, orderingNote } = await configAt('features');
  if (!ordering) throw new ApiError(503, 'ORDERING_OFF', orderingNote);
  if (stopped(account, 'ordering'))
    throw new ApiError(
      403,
      'ACCOUNT_RESTRICTED',
      'You can’t order at the moment. Call support to sort this out.',
    );
  if (!account.name) throw new ApiError(409, 'NAME_REQUIRED', 'Add your name before you order.');
  if (input.fulfilment === 'delivery' && !input.addressId)
    throw new ApiError(400, 'ADDRESS_REQUIRED', 'Choose a delivery address.');
  const { business, address, price, surge, km, checkout, rate, delivered } = await gather(
    deps,
    account,
    input,
  );
  await checkMethod(deps, input.paymentMethod);
  if (input.paymentMethod === 'cash') await checkCash(checkout, account, price.total);
  const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : undefined;
  checkTiming(business, scheduledFor);
  const minimum = Math.max(business.minOrder, checkout.minimumOrder);
  if (price.subtotal < minimum)
    throw new ApiError(409, 'BELOW_MINIMUM', `The minimum order here is ${formatMoney(minimum)}.`);
  if (price.lines.some((l) => l.product.flags?.ageRestricted) && !input.confirmAdult)
    throw new ApiError(409, 'ADULT_ONLY', 'Confirm you’re 18 or older to order this.');
  if (input.expectedTotal !== undefined && input.expectedTotal !== price.total)
    throw new ApiError(409, 'PRICE_CHANGED', 'The price has changed. Check the new total before you order.');

  const counter = await Counter.findOneAndUpdate(
    { id: 'order' },
    { $inc: { value: 1 }, $setOnInsert: { value: 1001 } },
    { upsert: true },
  );
  const budget = delivered?.subsidy ? await openBudget() : undefined;
  const orderId = newId();
  const now = new Date();
  // One change per product, in a fixed order, so two baskets can't block each other.
  const wanted = new Map<string, number>();
  for (const line of price.lines)
    wanted.set(String(line.product.id), (wanted.get(String(line.product.id)) ?? 0) + line.qty);

  try {
    return await transaction(async (session) => {
      const [order] = await Order.create(
        [
          {
            id: orderId,
            number: `K-${counter!.value}`,
            clientKey: input.clientKey,
            customerId: account.id,
            businessId: business.id,
            items: price.lines.map((l) => ({
              productId: l.product.id,
              name: l.product.name,
              variant: l.variant,
              addons: l.addons,
              note: l.note,
              qty: l.qty,
              unitPrice: l.unitPrice,
            })),
            subtotal: price.subtotal,
            deliveryFee: price.deliveryFee,
            discount: price.discount,
            total: price.total,
            promotions: price.promotions.map((p) => ({
              promotionId: p.promotion.id,
              amount: p.amount,
              funder: p.funder,
            })),
            code: input.code,
            commissionPct: rate.pct,
            commissionRuleId: rate.ruleId,
            commission: price.commission,
            serviceFee: price.serviceFee,
            credit: price.credit,
            surge,
            distanceKm: km,
            economics: delivered?.economics,
            subsidy: budget && { reserved: delivered!.subsidy, budget: budget.key },
            flags: delivered?.flags ?? [],
            review: business.review,
            slot: scheduledFor ? 'scheduled' : 'now',
            scheduledFor,
            address: address && {
              label: address.label,
              estate: address.estate,
              city: address.city,
              region: address.region,
              street: address.street,
              landmark: address.landmark,
              building: address.building,
              house: address.house,
              directions: address.directions,
              phone: address.phone,
              location: address.location,
            },
            instructions: input.instructions || undefined,
            paymentMethod: input.paymentMethod,
            paymentStatus: price.total === 0 ? 'paid' : 'unpaid',
            status: 'pending',
            history: [{ status: 'pending', at: now }],
            deliveryMode: input.fulfilment === 'pickup' ? 'pickup' : undefined,
            deliveryPinHash: deps.vault.hash('delivery-pin', `${orderId}:${deliveryPin(deps, orderId)}`),
          },
        ],
        { session },
      );
      for (const productId of [...wanted.keys()].sort())
        await moveStock(
          {
            productId,
            businessId: business.id,
            change: -wanted.get(productId)!,
            reason: 'order',
            by: account.id,
          },
          session,
        );
      if (budget) await reserveSubsidy(budget, delivered!.subsidy, session);
      await reservePromotions(deps, price, orderId, account.phone, session);
      await moveCredit(account.id, -price.credit, 'order', `order:${orderId}`, session, orderId);
      return order!;
    });
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    // Either the same checkout arrived twice, or a first-order code was just used elsewhere.
    const twin = await already();
    if (twin) return twin;
    throw new ApiError(400, 'CODE_REFUSED', 'That code is for your first order only.');
  }
}

type Set = Partial<
  Pick<OrderDoc, 'deliveryMode' | 'closeReason' | 'paymentStatus' | 'riderId' | 'failReason' | 'deliveredAt'>
>;

/**
 * The only way an order changes status. `scope` says whose order it is (404 if it isn't); `from` and
 * `when` say what must still be true of it (409 if not).
 */
export async function moveOrder(
  scope: object,
  from: readonly OrderStatus[],
  to: OrderStatus,
  session: Tx,
  set: Set = {},
  when: object = {},
): Promise<OrderDoc> {
  const order = await Order.findOneAndUpdate(
    { ...scope, ...when, status: { $in: from } },
    { $set: { ...set, status: to }, $push: { history: { status: to, at: new Date() } } },
    { session },
  );
  if (order) return order;
  if (!(await Order.exists(scope, { session }))) throw notFound('Order not found.');
  throw new ApiError(409, 'ORDER_MOVED_ON', 'This order has changed. Refresh to see where it is now.');
}

/** Cancels or rejects: returns stock and offers, and opens a refund if the customer had paid. */
/** Written when nobody at the shop had anything to do with it. */
export const NOT_THE_SHOP = { customer: 'Cancelled by customer', unpaid: 'Not paid in time' } as const;
/** The shop said no, cancelled or never answered. A customer who changed their mind isn't the shop's doing. */
export const TURNED_AWAY = sql`(${orders.status} in ('rejected', 'cancelled') and ${orders.failReason} is null
  and coalesce(${orders.closeReason}, '') not in (${NOT_THE_SHOP.customer}, ${NOT_THE_SHOP.unpaid}, ''))`;

export async function closeOrder(
  scope: object,
  from: readonly OrderStatus[],
  to: 'cancelled' | 'rejected',
  by: string,
  reason: string,
  session: Tx,
  set: Set = {},
): Promise<OrderDoc> {
  const order = await moveOrder(scope, from, to, session, { ...set, closeReason: reason });
  const quantities = new Map<string, number>();
  for (const item of order.items)
    quantities.set(String(item.productId), (quantities.get(String(item.productId)) ?? 0) + item.qty);
  for (const [productId, change] of [...quantities].sort())
    // A product the business has since removed has no stock to return to.
    if (await Product.exists({ id: productId }, { session }))
      await moveStock(
        {
          productId,
          businessId: order.businessId,
          change,
          reason: 'order',
          by,
        },
        session,
      );
  for (const { promotionId, amount } of order.promotions)
    await Promotion.updateOne(
      { id: promotionId },
      { $inc: { spent: -amount, redemptions: -1 } },
      { session },
    );
  await closeSubsidy(order, 0, session);
  await PromotionUse.deleteMany({ orderId: order.id }, { session });
  await moveCredit(order.customerId, order.credit, 'returned', `returned:${order.id}`, session, order.id);
  if (order.paymentStatus === 'paid' && order.total > 0)
    await Refund.create(
      [{ orderId: order.id, amount: order.total, reason: `Order ${to}: ${reason}`, kind: 'cancelled' }],
      {
        session,
      },
    );
  return order;
}

/** Marks it delivered and shares out the money. Cash counts as paid from now. */
export async function completeOrder(
  scope: object,
  from: readonly OrderStatus[],
  session: Tx,
  when: object = {},
): Promise<OrderDoc> {
  const order = await moveOrder(scope, from, 'delivered', session, { deliveredAt: new Date() }, when);
  if (order.paymentMethod === 'cash' && order.paymentStatus !== 'paid') {
    await Order.updateOne({ id: order.id }, { $set: { paymentStatus: 'paid' } }, { session });
    order.paymentStatus = 'paid';
  }
  // A KIOSK rider's trip is booked when it ends. Any other way of delivering costs KIOSK nothing.
  if (order.deliveryMode !== 'kiosk_rider') await closeSubsidy(order, 0, session);
  await settleOrder(order, session);
  return order;
}

export const isClosed = (status: OrderStatus) =>
  (CLOSED_ORDER_STATUSES as readonly string[]).includes(status);

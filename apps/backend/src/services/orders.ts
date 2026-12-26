import { sql } from 'drizzle-orm';
import { promotions } from '../models/commerce';
import {
  CLOSED_ORDER_STATUSES,
  PAYMENT_LABELS,
  type PaymentMethod,
  type OrderStatus,
} from '@kiosk/shared-types';
import { serviceFee, formatMoney, deliveryPrice } from '@kiosk/utilities';
import type { Basket, ConfigOf, CreateOrder } from '@kiosk/validation';
import { isDuplicate, newId, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Recipient } from '../models/recipients';
import { Address, Counter, Promotion, PromotionUse, Zone } from '../models/commerce';
import type { AccountDoc } from '../models/identity';
import { Business, Order, Product, type BusinessDoc, type OrderDoc } from '../models/marketplace';
import { orders } from '../models/marketplace';
import { Refund } from '../models/payments';
import { Shortage } from '../models/trust';
import { assessDelivery, closeSubsidy, openBudget, reserveSubsidy } from './margin';
import { stopped } from './accounts';
import { paymentMethods } from './countries';
import { commissionFor, configAt } from './config';
import { delivers, reach } from './area';
import { checkOpen, deliversAt, firstOpen } from './hours';
import { checkRestricted, checkRestrictedOrder, noted, restrictedAmong } from './restricted';
import { priceLines, priceOrder, type Price } from './pricing';
import { moveCredit } from './rewards';
import {
  cashForOthers,
  checkCashForOthers,
  checkRecipientRisk,
  checkRecipientRules,
  linkHashOf,
  linkTokenOf,
  markOfRecipient,
  noteRisk,
} from './recipients';
import type { Caller } from './sign-in-guard';
import { itemsToReturn, shortagesOf } from './shortages';
import { settleOrder, settleShortages } from './settle';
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
  const recipientId = delivery ? basket.recipientId : undefined;
  const addressId = delivery && !recipientId ? basket.addressId : undefined;
  const [business, products, offers, code, saved, recipient, firstOrder] = await Promise.all([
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
    recipientId ? Recipient.findOne({ id: recipientId, accountId: account.id }) : null,
    Order.exists({ customerId: account.id, status: { $nin: NOT_COUNTED } }).then((o) => !o),
  ]);
  if (!business) throw notFound('This business isn’t taking orders on KIOSK.');
  if (addressId && !saved) throw notFound('Choose a delivery address.');
  if (recipientId && !recipient) throw notFound('Choose who it’s for.');
  const others = await configAt('recipients');
  if (recipient) checkRecipientRules(others, account, recipient);
  // From here the fee, the time, the zone and the rider's trip all follow the recipient's place, not the buyer's.
  const address = recipient ? { ...recipient, label: 'Someone else', phone: undefined } : saved;

  const isFirstOrder =
    firstOrder &&
    !(
      code?.firstOrderOnly &&
      (await PromotionUse.exists({
        promotionId: code.id,
        phoneHash: deps.vault.hash('promo-phone', account.phone),
      }))
    );

  if (delivery && !delivers(business))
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
    if (address) {
      const there = reach(deliveryRules, zones, business, {
        estate: address.estate,
        at: address.location?.coordinates ?? centreOf(to!),
      });
      if (!there.ok)
        throw new ApiError(
          409,
          there.code,
          there.code === 'OUT_OF_AREA'
            ? `${business.name} doesn’t deliver to ${address.estate}.`
            : `${business.name} is too far away to deliver there.`,
        );
      ({ km } = there);
      deliveryFee = there.charge.fee;
      surge = there.charge.surge;
    } else {
      // Without an address yet, show the price for a delivery close by.
      km = 0;
      const nearby = deliveryPrice(deliveryRules, { km, from: business.estate, zoneFee: from.deliveryFee });
      deliveryFee = nearby?.fee ?? 0;
      surge = nearby?.surge ?? 0;
    }
  }
  const lines = priceLines(basket.items, products);
  const itemTotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  const restricted = await checkRestricted(
    business,
    lines.map((l) => l.product),
    delivery && address ? address.estate : business.estate,
  );
  const makeDays = Math.max(0, ...lines.map((l) => l.product.makeDays ?? 0));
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
  return {
    business,
    address,
    price,
    surge,
    km,
    checkout,
    rate,
    delivered,
    restricted,
    makeDays,
    recipient,
    others,
  };
}

export async function quote(deps: Deps, account: AccountDoc, basket: Basket) {
  const {
    address: _address,
    rate: _rate,
    delivered: _delivered,
    recipient,
    others,
    ...priced
  } = await gather(deps, account, basket);
  /** Whether cash is a choice at all, before the order's size. */
  const cashOffered = !recipient || cashForOthers(others, basket.gift);
  return { ...priced, cashOffered, credit: account.credit };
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

const DAY = 86_400_000;
/** When it was asked for, or when it can be ready if that is later. */
function timeFor(business: BusinessDoc, input: CreateOrder, makeDays: number): Date | undefined {
  const asked = input.scheduledFor ? new Date(input.scheduledFor) : undefined;
  if (!makeDays) return asked;
  const made = new Date(Date.now() + makeDays * DAY);
  const ready = firstOpen(business, made, input.fulfilment === 'delivery') ?? made;
  return asked && asked > ready ? asked : ready;
}

function checkTiming(
  business: BusinessDoc,
  rules: ConfigOf<'opening'>,
  scheduledFor: Date | undefined,
  { delivery, makeDays }: { delivery: boolean; makeDays: number },
): void {
  const now = Date.now();
  if (scheduledFor && makeDays) {
    if (scheduledFor.getTime() > now + (makeDays + 31) * DAY)
      throw new ApiError(400, 'BAD_TIME', 'Choose a time within a month of when it is made.');
  } else if (scheduledFor) {
    const wait = scheduledFor.getTime() - now;
    if (wait < 30 * 60_000 || wait > 7 * 86_400_000)
      throw new ApiError(400, 'BAD_TIME', 'Choose a time between 30 minutes and 7 days from now.');
  }
  checkOpen(business, rules, { scheduledFor, madeToOrder: makeDays > 0 }, new Date(now));
  if (delivery && !deliversAt(business, scheduledFor ?? new Date(now)))
    throw new ApiError(
      409,
      'NO_DELIVERY_NOW',
      `${business.name} delivers from ${business.deliveryHours!.from} to ${business.deliveryHours!.to}. Choose a time inside those hours.`,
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

/** What an order takes from the shelf: one change for each product and size, in a fixed order, so two can't block each other. */
function stockOf(
  items: {
    productId: string;
    variant?: string | undefined;
    qty: number;
    madeToOrder?: boolean | undefined;
  }[],
) {
  const wanted = new Map<string, { productId: string; variant?: string | undefined; qty: number }>();
  for (const { productId, variant, qty, madeToOrder } of items) {
    if (madeToOrder) continue;
    const key = `${productId} ${variant ?? ''}`;
    wanted.set(key, { productId, variant, qty: (wanted.get(key)?.qty ?? 0) + qty });
  }
  return [...wanted].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, w]) => w);
}

/** Per-order PIN, derived from a secret so it can be shown to the customer while only its hash is stored. */
export function deliveryPin(
  deps: Deps,
  { id, recipient }: { id: string; recipient?: { version?: number | undefined } | undefined },
): string {
  // Someone who was the recipient until the buyer changed it no longer knows the PIN.
  const version = recipient?.version ?? 1;
  const from = version > 1 ? `${id}:${version}` : id;
  return String(deps.vault.number('delivery-pin', from) % 10_000).padStart(4, '0');
}

export async function placeOrder(
  deps: Deps,
  account: AccountDoc,
  input: CreateOrder,
  who: Omit<Caller, 'phone'> = { ip: 'unknown' },
): Promise<OrderDoc> {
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
  if (input.fulfilment === 'delivery' && !input.addressId && !input.recipientId)
    throw new ApiError(400, 'ADDRESS_REQUIRED', 'Choose a delivery address.');
  /** Someone tried to buy something with a minimum age and couldn't. Kept without saying who it was for. */
  const refused = async (err: unknown): Promise<never> => {
    if (err instanceof ApiError) {
      const marked = await restrictedAmong(input.items.map((i) => i.productId));
      if (marked.size && (await Business.exists({ id: input.businessId })))
        await noted('order_refused', { businessId: input.businessId, by: account.id, detail: err.message });
    }
    throw err;
  };
  const {
    business,
    address,
    recipient,
    others,
    price,
    surge,
    km,
    checkout,
    rate,
    delivered,
    restricted,
    makeDays,
  } = await gather(deps, account, input).catch(refused);
  const delivery = input.fulfilment === 'delivery';
  await checkMethod(deps, input.paymentMethod);
  if (input.paymentMethod === 'cash') {
    if (recipient) checkCashForOthers(others, input.gift);
    await checkCash(checkout, account, price.total);
  }
  const scheduledFor = timeFor(business, input, makeDays);
  const opening = await configAt('opening');
  checkTiming(business, opening, scheduledFor, { delivery, makeDays });
  const minimum = Math.max(business.minOrder, checkout.minimumOrder);
  if (price.subtotal < minimum)
    throw new ApiError(409, 'BELOW_MINIMUM', `The minimum order here is ${formatMoney(minimum)}.`);
  if (restricted)
    try {
      checkRestrictedOrder(restricted, {
        ...input,
        delivery,
        at: scheduledFor ?? new Date(),
        now: !scheduledFor,
      });
    } catch (err) {
      await refused(err);
    }
  if (input.expectedTotal !== undefined && input.expectedTotal !== price.total)
    throw new ApiError(409, 'PRICE_CHANGED', 'The price has changed. Check the new total before you order.');
  // Last, because a code works once.
  const signs = recipient
    ? await checkRecipientRisk(
        deps,
        account,
        recipient,
        { confirmCode: input.confirmCode, value: price.total + price.credit, config: others },
        who,
      )
    : [];

  const counter = await Counter.findOneAndUpdate(
    { id: 'order' },
    { $inc: { value: 1 }, $setOnInsert: { value: 1001 } },
    { upsert: true },
  );
  const budget = delivered?.subsidy ? await openBudget() : undefined;
  const orderId = newId();
  const now = new Date();
  const wanted = stockOf(
    price.lines.map((l) => ({
      productId: l.product.id,
      variant: l.variant,
      qty: l.qty,
      madeToOrder: Boolean(l.product.makeDays),
    })),
  );

  try {
    return await transaction(async (session) => {
      // Checkout takes time. The shop may have closed, paused or been suspended since, so this looks again and holds it.
      const shop = await Business.findOne({ id: business.id }).session(session).forShare().orFail();
      checkTiming(shop, opening, scheduledFor, { delivery, makeDays });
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
              measurements: l.measurements,
              ...(l.product.makeDays && { madeToOrder: true }),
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
            idAge: restricted?.config.minimumAge,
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
            ...(recipient && {
              recipient: {
                name: recipient.name,
                phone: recipient.phone,
                altPhone: recipient.altPhone || undefined,
                gift: input.gift,
                message: input.message || undefined,
                // Whoever is asked for cash is told who sent it.
                showSender: input.showSender || input.paymentMethod === 'cash',
                phoneHash: markOfRecipient(deps, recipient.phone),
                version: 1,
              },
              recipientLinkHash: linkHashOf(deps, linkTokenOf(deps, orderId, 1)),
            }),
            instructions: input.instructions || undefined,
            paymentMethod: input.paymentMethod,
            paymentStatus: price.total === 0 ? 'paid' : 'unpaid',
            status: 'pending',
            history: [{ status: 'pending', at: now }],
            deliveryMode: input.fulfilment === 'pickup' ? 'pickup' : undefined,
            deliveryPinHash: deps.vault.hash(
              'delivery-pin',
              `${orderId}:${deliveryPin(deps, { id: orderId })}`,
            ),
          },
        ],
        { session },
      );
      if (restricted)
        await noted(
          'order_placed',
          {
            businessId: business.id,
            orderId,
            by: account.id,
            detail: `${restricted.names.join(', ')}. Said they are ${restricted.config.minimumAge} or older and accepted terms ${restricted.version}`,
          },
          session,
        );
      for (const { qty, ...what } of wanted)
        await moveStock(
          {
            ...what,
            businessId: business.id,
            change: -qty,
            reason: 'order',
            by: account.id,
          },
          session,
        );
      for (const [kind, detail] of signs)
        await noteRisk(
          kind,
          { accountId: account.id, orderId, phoneHash: markOfRecipient(deps, recipient!.phone), detail },
          session,
        );
      if (recipient?.keep)
        await Recipient.updateOne({ id: recipient.id }, { $set: { lastUsedAt: now } }, { session });
      else if (recipient) await Recipient.deleteOne({ id: recipient.id }, { session });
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
    if (!input.code) throw err;
    throw new ApiError(400, 'CODE_REFUSED', 'That code is for your first order only.');
  }
}

type Set = Partial<
  Pick<
    OrderDoc,
    | 'deliveryMode'
    | 'closeReason'
    | 'paymentStatus'
    | 'riderId'
    | 'carrierId'
    | 'idCheckedAt'
    | 'failReason'
    | 'deliveredAt'
  >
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
export const NO_ANSWER = 'The shop didn’t answer in time';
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
  const missing = await shortagesOf(order.id, session);
  if (missing.some((m) => m.status === 'asked'))
    await Shortage.updateMany(
      { orderId: order.id, status: 'asked' },
      { $set: { status: 'withdrawn', answeredAt: new Date() } },
      { session },
    );
  for (const { qty, ...what } of stockOf(itemsToReturn(order, missing)))
    // A product the business has since removed has no stock to return to.
    if (await Product.exists({ id: what.productId }, { session }))
      await moveStock(
        {
          ...what,
          businessId: order.businessId,
          change: qty,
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

/**
 * Marks it delivered and shares out the money. Cash counts as paid from now. `by` is whoever handed it over; for goods
 * with a minimum age they have looked at ID by now, which `checkHandover` makes sure of.
 */
export async function completeOrder(
  scope: object,
  from: readonly OrderStatus[],
  by: string,
  session: Tx,
  when: object = {},
): Promise<OrderDoc> {
  const now = new Date();
  const order = await moveOrder(scope, from, 'delivered', session, { deliveredAt: now }, when);
  if (order.idAge) {
    await Order.updateOne({ id: order.id }, { $set: { idCheckedAt: now } }, { session });
    await noted(
      'id_checked',
      { businessId: order.businessId, orderId: order.id, by, detail: `${order.idAge} or older` },
      session,
    );
  }
  if (order.paymentMethod === 'cash' && order.paymentStatus !== 'paid') {
    await Order.updateOne({ id: order.id }, { $set: { paymentStatus: 'paid' } }, { session });
    order.paymentStatus = 'paid';
  }
  // A KIOSK rider's trip is booked when it ends. Any other way of delivering costs KIOSK nothing.
  if (order.deliveryMode !== 'kiosk_rider') await closeSubsidy(order, 0, session);
  await settleOrder(order, session);
  await settleShortages(order, session);
  return order;
}

export const isClosed = (status: OrderStatus) =>
  (CLOSED_ORDER_STATUSES as readonly string[]).includes(status);

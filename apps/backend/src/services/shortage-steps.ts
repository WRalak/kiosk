import { formatMoney } from '@kiosk/utilities';
import type { Deps } from '../app';
import { isDuplicate, transaction, type Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import { Promotion } from '../models/commerce';
import { Business, Order, Product, type OrderDoc } from '../models/marketplace';
import { Shortage, type ShortageDoc } from '../models/trust';
import { notify } from './notify';
import { noteOrder } from './order-record';
import { closeOrder } from './orders';
import { restrictedAmong } from './restricted';
import { itemsNow, shortagesOf } from './shortages';
import { inStock, moveStock } from './stock';
import { orderStaffOf } from './tracking';

/** While the shop is still putting it together. Before that it can say no; after that the bag is closed. */
const OPEN = ['accepted', 'preparing'] as const;

/** Holds the order, so an answer, a cancellation and "it's ready" can't pass each other. */
async function hold(scope: object, session: Tx): Promise<OrderDoc> {
  const order = await Order.findOne(scope).session(session).forUpdate();
  if (!order) throw notFound('Order not found.');
  if (!(OPEN as readonly string[]).includes(order.status))
    throw new ApiError(409, 'ORDER_MOVED_ON', 'This order has changed. Refresh to see where it is now.');
  return order;
}

/** The customer's share of a price: what is left after the discounts on goods. Never more than they paid for it. */
async function shareOf(order: OrderDoc) {
  const used = await Promotion.find({ id: { $in: order.promotions.map((p) => p.promotionId) } });
  const onDelivery = new Set(used.filter((p) => p.type === 'free_delivery').map((p) => p.id));
  const offGoods = order.promotions.reduce((n, p) => n + (onDelivery.has(p.promotionId) ? 0 : p.amount), 0);
  return (goods: number) =>
    order.subtotal ? Math.floor((goods * Math.max(0, order.subtotal - offGoods)) / order.subtotal) : 0;
}

/** The shop says it can't supply part of an order, and may offer something else that isn't dearer. */
export async function askAbout(
  deps: Deps,
  scope: object,
  ask: { line: number; qty: number; offerId?: string | undefined },
  by: string,
): Promise<OrderDoc> {
  const order = await transaction(async (session) => {
    const order = await hold(scope, session);
    const item = order.items[ask.line];
    if (!item || ask.qty > item.qty) throw new ApiError(400, 'BAD_LINE', 'Choose something on this order.');
    const missing = await shortagesOf(order.id, session);
    const share = await shareOf(order);

    let offer: { offerId: string; offerName: string; offerPrice: number; offSwapped: number } | undefined;
    if (ask.offerId) {
      const product = await Product.findOne({
        id: ask.offerId,
        businessId: order.businessId,
        available: true,
        blocked: false,
      }).session(session);
      if (!product || !inStock(product) || product.stock < ask.qty || product.id === item.productId)
        throw new ApiError(409, 'NOT_ON_SALE', 'Choose something that is on sale and in stock.');
      // Anything that needs a choice, a measurement or a check of papers has to be ordered by the customer.
      const marked = await restrictedAmong([product.id]);
      if (
        product.variants.length ||
        product.measurements.length ||
        product.makeDays ||
        product.flags?.prescription ||
        product.flags?.ageRestricted ||
        marked.size
      )
        throw new ApiError(
          409,
          'CANT_OFFER',
          `${product.name} can’t be sent instead. Choose something else.`,
        );
      if (product.price > item.unitPrice)
        throw new ApiError(
          409,
          'TOO_DEAR',
          `Choose something for ${formatMoney(item.unitPrice)} or less. The customer never pays more than they agreed to.`,
        );
      offer = {
        offerId: product.id,
        offerName: product.name,
        offerPrice: product.price,
        offSwapped: share((item.unitPrice - product.price) * ask.qty),
      };
    }

    const offLeft = share(item.unitPrice * ask.qty);
    // What is still open could be left out as well, so it counts as gone.
    const gone = missing.map((m) => (m.status === 'asked' ? { ...m, status: 'left_out' as const } : m));
    const left = itemsNow(order, gone).reduce((n, i) => n + i.qty, 0);
    if (!offer && left - ask.qty <= 0)
      throw new ApiError(409, 'NOTHING_LEFT', 'Nothing would be left to send. Cancel the order instead.');
    const most = missing.reduce((n, m) => n + (m.status === 'asked' ? m.offLeft : m.off), 0);
    if (most + offLeft > order.total)
      throw new ApiError(
        409,
        'CALL_SUPPORT',
        'KIOSK credit paid for most of this order, so it can’t be changed here. Cancel it, or call KIOSK support.',
      );
    try {
      await Shortage.create(
        {
          orderId: order.id,
          line: ask.line,
          productId: item.productId,
          name: [item.name, item.variant].filter(Boolean).join(' · '),
          qty: ask.qty,
          unitPrice: item.unitPrice,
          ...offer,
          offLeft,
          askedBy: by,
        },
        { session },
      );
    } catch (err) {
      if (isDuplicate(err)) throw new ApiError(409, 'ALREADY_ASKED', 'You’ve already asked about that.');
      throw err;
    }
    await noteOrder(
      order.id,
      'item_missing',
      { value: `${ask.qty} × ${item.name}${offer ? `; offered ${offer.offerName}` : ''}` },
      session,
    );
    return order;
  });
  deps.background(tellCustomer(deps, order), 'Missing item');
  return order;
}

async function tellCustomer(deps: Deps, order: OrderDoc): Promise<void> {
  const { name, category } = await Business.findById(order.businessId).orFail();
  // It shows on a locked phone, so it never says what it is.
  const shop = category === 'pharmacy' ? 'The shop' : name;
  await notify(
    deps,
    [order.customerId],
    {
      title: 'Something isn’t in stock',
      body: `${shop} doesn’t have everything for order ${order.number}. Choose what to do in the app.`,
      path: `/customer/track/${order.id}`,
    },
    { to: 'customer', sms: true },
  );
}

async function openAsk(orderId: string, id: string, session: Tx): Promise<ShortageDoc> {
  const found = await Shortage.findOne({ id, orderId }).session(session);
  if (!found) throw notFound('Not found.');
  if (found.status !== 'asked') throw new ApiError(409, 'ALREADY_ANSWERED', 'That has already been decided.');
  return found;
}

/** Only the customer decides. What they pay can only go down. */
export async function answer(
  deps: Deps,
  scope: { id: string; customerId: string },
  id: string,
  choice: 'left_out' | 'swapped' | 'cancelled',
): Promise<OrderDoc> {
  const order = await transaction(async (session) => {
    const order = await hold(scope, session);
    const ask = await openAsk(order.id, id, session);
    if (choice === 'swapped') {
      if (!ask.offerId) throw new ApiError(400, 'NO_OFFER', 'The shop didn’t offer anything else.');
      await moveStock(
        {
          productId: ask.offerId,
          businessId: order.businessId,
          change: -ask.qty,
          reason: 'order',
          by: scope.customerId,
        },
        session,
      );
    }
    if (choice === 'left_out') {
      const missing = await shortagesOf(order.id, session);
      if (
        !itemsNow(
          order,
          missing.map((m) => (m.id === ask.id ? { ...m, status: choice } : m)),
        ).length
      )
        throw new ApiError(409, 'NOTHING_LEFT', 'Nothing would be left to send. Cancel the order instead.');
    }
    await Shortage.updateOne(
      { id: ask.id, status: 'asked' },
      {
        $set: {
          status: choice,
          answeredAt: new Date(),
          off: choice === 'left_out' ? ask.offLeft : choice === 'swapped' ? ask.offSwapped! : 0,
        },
      },
      { session },
    );
    await noteOrder(
      order.id,
      'item_answer',
      {
        value: {
          left_out: `Send it without ${ask.name}`,
          swapped: `Take ${ask.offerName} instead`,
          cancelled: 'Cancel the order',
        }[choice],
      },
      session,
    );
    return choice === 'cancelled'
      ? closeOrder(
          scope,
          OPEN,
          'cancelled',
          scope.customerId,
          'The shop didn’t have everything that was ordered',
          session,
        )
      : order;
  });
  const work = async () =>
    notify(
      deps,
      await orderStaffOf(order.businessId),
      {
        title: choice === 'cancelled' ? 'Order cancelled' : 'The customer has decided',
        body: `Open order ${order.number} to see what to send.`,
        path: `/business/order/${order.id}`,
      },
      { to: 'business', sms: false },
    );
  if (choice !== 'cancelled') deps.background(work(), 'Missing item answered');
  return order;
}

/** The shop found it after all. */
export async function takeBack(scope: object, id: string): Promise<OrderDoc> {
  return transaction(async (session) => {
    const order = await hold(scope, session);
    const ask = await openAsk(order.id, id, session);
    await Shortage.updateOne(
      { id: ask.id, status: 'asked' },
      { $set: { status: 'withdrawn', answeredAt: new Date() } },
      { session },
    );
    await noteOrder(order.id, 'item_answer', { value: `The shop has ${ask.name} after all` }, session);
    return order;
  });
}

/** A bag can't be closed while the customer is still being asked what goes in it. */
export async function checkAnswered(orderId: string, session: Tx): Promise<void> {
  if ((await shortagesOf(orderId, session)).some((m) => m.status === 'asked'))
    throw new ApiError(
      409,
      'WAITING_FOR_CUSTOMER',
      'The customer hasn’t decided about what is missing. Call them, or take the question back.',
    );
}

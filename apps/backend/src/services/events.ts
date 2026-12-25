import { formatMoney } from '@kiosk/utilities';
import { STAFF_ACCESS, STAFF_ROLES, type OrderStatus } from '@kiosk/shared-types';
import type { Deps } from '../app';
import { Job } from '../models/delivery';
import { Rider, Order, Business, Staff, type BusinessDoc, type OrderDoc } from '../models/marketplace';
import { ridersNear } from './jobs';
import { notify } from './notify';
import { tellRecipient } from './recipient-orders';
import { broadcastOrder, changed } from './tracking';

/** Marks that the shop has heard about the order, beside the steps the customer has. */
export const ARRIVED = 'arrived';
const ORDER_STAFF = STAFF_ROLES.filter((r) => STAFF_ACCESS[r].includes('orders'));

/** Why it didn't reach the recipient, for the buyer, who wasn't there. */
const NOT_HANDED: Record<string, string> = {
  no_answer: 'Nobody answered.',
  bad_address: 'The rider couldn’t find the address.',
  refused: 'They didn’t take it.',
};
const FOR_RECIPIENT: Partial<Record<OrderStatus, 'on_the_way' | 'delivered' | 'cancelled'>> = {
  on_the_way: 'on_the_way',
  delivered: 'delivered',
  cancelled: 'cancelled',
  rejected: 'cancelled',
};

function forCustomer(
  o: OrderDoc,
  { name, category }: BusinessDoc,
): { title: string; body: string; sms: boolean } | null {
  // This shows on a locked phone, where what someone buys from a pharmacy is nobody else's business.
  const shop = category === 'pharmacy' ? 'the shop' : name;
  /** The buyer's own word for the person, to tell this order from one that comes to them. */
  const other = o.recipient?.name?.split(/\s+/)[0];
  const start = shop[0]!.toUpperCase() + shop.slice(1);
  const texts: Partial<Record<OrderStatus, [string, string, boolean]>> = {
    accepted: ['Order accepted', `${start} accepted order ${o.number}.`, false],
    preparing: ['Being prepared', `${start} is preparing order ${o.number}.`, false],
    ready:
      o.deliveryMode === 'pickup'
        ? ['Ready to collect', `Order ${o.number} is ready to collect at ${shop}.`, true]
        : ['Order ready', `Order ${o.number} is packed and waiting for a rider.`, false],
    rider_assigned: [
      'Rider on the way to the shop',
      `A rider is heading to ${shop} for order ${o.number}.`,
      false,
    ],
    picked_up: [
      'Order collected',
      `The rider has order ${o.number} and has another stop before yours.`,
      false,
    ],
    on_the_way: [
      'On the way',
      other
        ? `Order ${o.number} from ${shop} is on the way to ${other}.`
        : o.deliveryMode === 'kiosk_rider'
          ? `Order ${o.number} from ${shop} is on the way. Your delivery PIN is in the app.`
          : `Order ${o.number} from ${shop} is on the way.`,
      true,
    ],
    delivered: other
      ? ['Delivered', `${other} has order ${o.number} from ${shop}.`, true]
      : ['Delivered', `Order ${o.number} from ${shop} has been delivered. Enjoy!`, false],
    cancelled:
      other && o.failReason
        ? [
            'Not delivered',
            `We couldn’t hand order ${o.number} to ${other}. ${NOT_HANDED[o.failReason] ?? ''}`.trim(),
            true,
          ]
        : ['Order cancelled', `Order ${o.number} was cancelled. ${o.closeReason ?? ''}`.trim(), true],
    rejected: [
      'Order not accepted',
      `${start} couldn’t take order ${o.number}. ${o.closeReason ?? ''}`.trim(),
      true,
    ],
  };
  const found = texts[o.status];
  return found ? { title: found[0], body: found[1], sms: found[2] } : null;
}

/** Tells everyone who should know that an order has moved. Runs after the response has gone. */
export function orderChanged(deps: Deps, orderId: string): void {
  const work = async () => {
    changed(deps, 'order');
    await broadcastOrder(deps, orderId);
    const order = await Order.findById(orderId);
    if (!order) return;
    const business = await Business.findById(order.businessId).orFail();
    // One trip can carry several orders, and each change to it comes through here for all of them.
    const { matchedCount: fresh } = await Order.updateOne(
      { id: orderId, told: { $ne: order.status } },
      { $addToSet: { told: order.status } },
    );
    const text = fresh ? forCustomer(order, business) : null;
    if (text)
      await notify(
        deps,
        [order.customerId],
        { title: text.title, body: text.body, path: `/customer/track/${orderId}` },
        { to: 'customer', sms: text.sms },
      );
    const news = FOR_RECIPIENT[order.status];
    if (fresh && news) await tellRecipient(deps, order, news);
    if (fresh && order.status === 'cancelled' && order.riderId) {
      const rider = await Rider.findById(order.riderId);
      if (rider && !order.failReason)
        await notify(
          deps,
          [rider.accountId],
          { title: 'Order cancelled', body: `Order ${order.number} was cancelled.`, path: '/rider' },
          { to: 'rider', sms: true },
        );
    }
    if (order.status === 'ready' && order.deliveryMode === 'kiosk_rider') {
      const job = await Job.findOne({ 'drops.orderId': orderId, status: 'offered' });
      if (job)
        await notify(
          deps,
          await ridersNear(job),
          {
            title: `New job: ${formatMoney(job.earnings)}`,
            body: `Collect from ${business.name}, ${job.estate}.`,
            path: '/rider/jobs',
          },
          { to: 'rider', sms: false },
        );
    }
  };
  deps.background(work(), 'Order update');
}

/** M-Pesa sends its own SMS, so this is only for the app. */
export function paymentArrived(deps: Deps, order: OrderDoc): void {
  deps.background(
    notify(
      deps,
      [order.customerId],
      {
        title: 'Payment received',
        body: `${formatMoney(order.total)} for order ${order.number} is confirmed.`,
        path: `/customer/track/${order.id}`,
      },
      { to: 'customer', sms: false },
    ),
    'Payment notice',
  );
}

/** A business hears about an order once it can act on it: placed with cash, or paid by M-Pesa. */
export function orderArrived(deps: Deps, order: OrderDoc): void {
  const work = async () => {
    // It can be reached twice: paid in cash first and then by phone, or found again after a restart.
    const { matchedCount } = await Order.updateOne(
      { id: order.id, told: { $ne: ARRIVED } },
      { $addToSet: { told: ARRIVED } },
    );
    if (!matchedCount) return;
    // Only now: an order nobody has paid for may never come.
    await tellRecipient(deps, order, 'sent_to_you');
    const kind = order.recipient
      ? order.recipient.gift
        ? ', a gift for someone else'
        : ', for someone else'
      : '';
    const staff = await Staff.find({
      businessId: order.businessId,
      active: true,
      staffRole: { $in: ORDER_STAFF },
    });
    await notify(
      deps,
      staff.filter((s) => s.staffRole !== 'owner').map((s) => s.accountId),
      {
        title: 'New order',
        body: `Order ${order.number}, ${formatMoney(order.total)}${kind}.`,
        path: `/business/order/${order.id}`,
      },
      { to: 'business', sms: false },
    );
    await notify(
      deps,
      staff.filter((s) => s.staffRole === 'owner').map((s) => s.accountId),
      {
        title: 'New order',
        body: `New order ${order.number}, ${formatMoney(order.total)}${kind}. Open the app to accept it.`,
        path: `/business/order/${order.id}`,
      },
      { to: 'business', sms: true },
    );
    changed(deps, 'order');
    await broadcastOrder(deps, order.id);
  };
  deps.background(work(), 'New order notice');
}

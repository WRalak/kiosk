import type { Types } from 'mongoose';
import { STAFF_ACCESS, STAFF_ROLES, type OrderStatus } from '@kiosk/shared';
import type { Deps } from '../app';
import { Job } from '../models/delivery';
import { Rider, Order, Business, Staff, type OrderDoc } from '../models/marketplace';
import { ridersNear } from './jobs';
import { notify } from './notify';
import { broadcastOrder } from './tracking';

const ORDER_STAFF = STAFF_ROLES.filter((r) => STAFF_ACCESS[r].includes('orders'));

function forCustomer(o: OrderDoc, shop: string): { title: string; body: string; sms: boolean } | null {
  const texts: Partial<Record<OrderStatus, [string, string, boolean]>> = {
    accepted: ['Order accepted', `${shop} accepted order ${o.number}.`, false],
    ready:
      o.deliveryMode === 'pickup'
        ? ['Ready to collect', `Order ${o.number} is ready to collect at ${shop}.`, true]
        : ['Order ready', `Order ${o.number} is packed and waiting for a rider.`, false],
    rider_assigned: [
      'Rider on the way to the shop',
      `A rider is heading to ${shop} for order ${o.number}.`,
      false,
    ],
    on_the_way: [
      'On the way',
      o.deliveryMode === 'kiosk_rider'
        ? `Order ${o.number} from ${shop} is on the way. Your delivery PIN is in the app.`
        : `Order ${o.number} from ${shop} is on the way.`,
      true,
    ],
    delivered: ['Delivered', `Order ${o.number} from ${shop} has been delivered. Enjoy!`, false],
    cancelled: ['Order cancelled', `Order ${o.number} was cancelled. ${o.closeReason ?? ''}`.trim(), true],
    rejected: [
      'Order not accepted',
      `${shop} couldn’t take order ${o.number}. ${o.closeReason ?? ''}`.trim(),
      true,
    ],
  };
  const found = texts[o.status];
  return found ? { title: found[0], body: found[1], sms: found[2] } : null;
}

/** Tells everyone who should know that an order has moved. Runs after the response has gone. */
export function orderChanged(deps: Deps, orderId: Types.ObjectId): void {
  const work = async () => {
    await broadcastOrder(deps, orderId);
    const order = await Order.findById(orderId);
    if (!order) return;
    const business = await Business.findById(order.businessId).orFail();
    const text = forCustomer(order, business.name);
    if (text)
      await notify(
        deps,
        [order.customerId],
        { title: text.title, body: text.body, path: `/customer/track/${orderId}` },
        { sms: text.sms },
      );
    if (order.status === 'cancelled' && order.riderId) {
      const rider = await Rider.findById(order.riderId);
      if (rider && !order.failReason)
        await notify(
          deps,
          [rider.accountId],
          { title: 'Order cancelled', body: `Order ${order.number} was cancelled.`, path: '/rider' },
          { sms: true },
        );
    }
    if (order.status === 'ready' && order.deliveryMode === 'kiosk_rider') {
      const job = await Job.findOne({ 'drops.orderId': orderId, status: 'offered' });
      if (job)
        await notify(
          deps,
          await ridersNear(job),
          {
            title: `New job: KSh ${job.earnings}`,
            body: `Collect from ${business.name}, ${job.estate}.`,
            path: '/rider/jobs',
          },
          { sms: false },
        );
    }
  };
  deps.background(work(), 'Order update');
}

/** A business hears about an order once it can act on it: placed with cash, or paid by M-Pesa. */
export function orderArrived(deps: Deps, order: OrderDoc): void {
  const work = async () => {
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
        body: `Order ${order.number}, KSh ${order.total}.`,
        path: `/business/order/${order._id}`,
      },
      { sms: false },
    );
    await notify(
      deps,
      staff.filter((s) => s.staffRole === 'owner').map((s) => s.accountId),
      {
        title: 'New order',
        body: `New order ${order.number}, KSh ${order.total}. Open the app to accept it.`,
        path: `/business/order/${order._id}`,
      },
      { sms: true },
    );
    await broadcastOrder(deps, order._id);
  };
  deps.background(work(), 'New order notice');
}

import { sql } from 'drizzle-orm';
import { orders } from '../models/marketplace';
import { ORDER_STATUSES } from '@kiosk/shared-types';
import { transaction } from '../db';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { Order } from '../models/marketplace';
import { configAt } from './config';
import { ARRIVED, orderArrived, orderChanged } from './events';
import { closeOrder } from './orders';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** A shop can act on it: it is paid, or cash on delivery. */
const PAYABLE = { $or: [{ paymentMethod: 'cash' as const }, { paymentStatus: 'paid' as const }] };

/**
 * People are told about a change just after it is saved. If the server stops in between, nobody would ever hear, and a
 * shop would never see a paid order. This finds changes from the last hour that nobody was told about.
 */
export async function tellMissed(deps: Deps, now = Date.now()): Promise<number> {
  const recent = { updatedAt: { $gte: new Date(now - 60 * MINUTE), $lte: new Date(now - 2 * MINUTE) } };
  const [arrived, moved] = await Promise.all([
    Order.find({ status: 'pending', ...recent, ...PAYABLE, told: { $ne: ARRIVED } }).limit(100),
    Order.find({
      status: { $in: ORDER_STATUSES.filter((s) => s !== 'pending') },
      ...recent,
      $sql: sql`${orders.status} <> all(${orders.told})`,
    })
      .select('id')
      .limit(100),
  ]);
  for (const order of arrived) orderArrived(deps, order);
  for (const { id } of moved) orderChanged(deps, id);
  return arrived.length + moved.length;
}

/** Cancels orders the shop never answered, if staff have set a time for it. A paid customer gets a refund to approve. */
export async function closeUnanswered(deps: Deps, now = Date.now()): Promise<number> {
  const { acceptMinutes } = await configAt('checkout');
  if (!acceptMinutes) return 0;
  const cut = new Date(now - acceptMinutes * MINUTE);
  const waiting = {
    status: 'pending' as const,
    $and: [
      PAYABLE,
      {
        $or: [
          { scheduledFor: { $exists: false }, updatedAt: { $lte: cut } },
          { scheduledFor: { $lte: cut } },
          // Something that takes weeks to make still needs its answer within a day.
          {
            'items.madeToOrder': true,
            createdAt: { $lte: new Date(Math.min(now - DAY, cut.getTime())) },
          },
        ],
      },
    ],
  };
  let closed = 0;
  for (const order of await Order.find(waiting).limit(100))
    try {
      await transaction((session) =>
        closeOrder(
          { id: order.id },
          ['pending'],
          'cancelled',
          order.customerId,
          'The shop didn’t answer in time',
          session,
        ),
      );
      closed++;
      orderChanged(deps, order.id);
    } catch (err) {
      // The shop answered, or the customer cancelled, a moment ago.
      if (!(err instanceof ApiError)) throw err;
    }
  return closed;
}

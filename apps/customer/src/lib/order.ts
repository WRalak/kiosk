import type { OrderStatus } from '@kiosk/shared-types';
import type { CustomerOrder } from '@kiosk/validation';
import type { Key } from '@/i18n';

export type Tone = 'green' | 'orange' | 'sand' | 'red';

export function badge(order: { status: OrderStatus; paymentStatus: string; paymentMethod?: string }): {
  label: Key;
  tone: Tone;
} {
  if (order.paymentStatus === 'refunded') return { label: 'status.refunded', tone: 'sand' };
  if (order.status === 'delivered') return { label: 'status.delivered', tone: 'green' };
  if (order.status === 'cancelled') return { label: 'status.cancelled', tone: 'sand' };
  if (order.status === 'rejected') return { label: 'status.rejected', tone: 'red' };
  if (order.status === 'pending' && ['failed', 'processing'].includes(order.paymentStatus))
    return { label: 'status.unpaid', tone: 'red' };
  return { label: `status.${order.status}`, tone: 'orange' };
}

export const isClosed = (status: OrderStatus) => ['delivered', 'cancelled', 'rejected'].includes(status);

interface Step {
  label: Key;
  at: string | null;
  state: 'done' | 'now' | 'next';
}

/** The seven steps in the design. Orders without a KIOSK rider, or collected in person, have fewer. */
export function timeline(order: CustomerOrder): Step[] {
  const pickup = !order.address;
  const steps: [Key, OrderStatus[]][] = [
    ['track.placed', ['pending']],
    ['track.accepted', ['accepted']],
    ['track.preparing', ['preparing']],
    [pickup ? 'track.readyToCollect' : 'track.ready', ['ready', 'rider_assigned']],
    ...(!pickup && order.deliveryMode !== 'own_staff'
      ? [['track.pickedUp', ['picked_up']] as [Key, OrderStatus[]]]
      : []),
    ...(!pickup ? [['track.onTheWay', ['on_the_way']] as [Key, OrderStatus[]]] : []),
    [pickup ? 'track.collected' : 'track.delivered', ['delivered']],
  ];
  const current = steps.findIndex(([, statuses]) => statuses.includes(order.status));
  return steps.map(([label, statuses], i) => {
    const at = order.history.find((h) => statuses.includes(h.status))?.at ?? null;
    const finished =
      order.status === 'delivered' || order.status === 'cancelled' || order.status === 'rejected';
    // "Placed" and "picked up" are over the moment they happen; the rest last until the next step.
    const over = i < current || (finished && at !== null) || (i === current && i === 0);
    return { label, at, state: over ? 'done' : i === current ? 'now' : 'next' };
  });
}

export function progress(order: CustomerOrder): number {
  const steps = timeline(order);
  const reached = steps.filter((s) => s.state !== 'next').length;
  return reached / steps.length;
}

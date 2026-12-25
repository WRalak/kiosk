import type { OrderStatus } from '@kiosk/shared-types';
import { formatMoney } from '@kiosk/utilities';
import type { businessOrderSummary } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Dot } from '@kiosk/ui/category';
import { Lock, ShoppingBag } from '@kiosk/ui/icons';
import { Pressable, View } from 'react-native';
import type { z } from 'zod';
import { t, type Key } from '@/i18n';
import { avatars } from '@kiosk/ui/brand';
import { clock, dayName, daysAgo } from '@kiosk/utilities/time';
import { useCan, useShop } from '@/lib/work';
import { Notice } from '@kiosk/ui/states';
import { Badge, Card, colors, Picture, Row, Text, type Tone } from '@kiosk/ui';

export type ShopOrder = z.output<typeof businessOrderSummary>;
export type Stage = 'new' | 'preparing' | 'ready' | 'done';
const STAGES: Record<OrderStatus, Stage> = {
  pending: 'new',
  accepted: 'preparing',
  preparing: 'preparing',
  ready: 'ready',
  rider_assigned: 'ready',
  picked_up: 'ready',
  on_the_way: 'ready',
  delivered: 'done',
  cancelled: 'done',
  rejected: 'done',
};
export const stageOf = (o: Pick<ShopOrder, 'status'>) => STAGES[o.status];
export function shopBadge(status: OrderStatus): { label: Key; tone: Tone } {
  if (status === 'pending') return { label: 'shopOrder.new', tone: 'yellow' };
  if (status === 'delivered') return { label: 'status.delivered', tone: 'green' };
  if (status === 'cancelled') return { label: 'status.cancelled', tone: 'sand' };
  if (status === 'rejected') return { label: 'shopOrder.rejected', tone: 'red' };
  return { label: `status.${status}`, tone: 'orange' };
}
export const paidLabel = (
  o: Pick<ShopOrder, 'paymentMethod' | 'paymentStatus'>,
): { label: Key; tone: Tone } =>
  o.paymentStatus === 'refunded'
    ? { label: 'status.refunded', tone: 'sand' }
    : o.paymentStatus === 'paid'
      ? { label: o.paymentMethod === 'cash' ? 'track.paidCash' : 'shopOrder.mpesaPaid', tone: 'green' }
      : { label: o.paymentMethod === 'cash' ? 'shopOrder.cash' : 'status.unpaid', tone: 'sand' };

export function ago(at: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000));
  if (minutes < 60) return t('ago.minutes', { n: minutes });
  return daysAgo(at) === 0 ? clock(at) : dayName(at);
}

export function ShopOrderCard({ order }: { order: ShopOrder }) {
  const router = useRouter();
  const isNew = order.status === 'pending';
  const state = shopBadge(order.status);
  const paid = paidLabel(order);
  const items = order.items
    .map((i) => `${i.qty}× ${[i.name, i.variant].filter(Boolean).join(' ')}`)
    .join(', ');
  const about = [
    `#${order.number}`,
    order.scheduledFor ? `${dayName(order.scheduledFor)} ${clock(order.scheduledFor)}` : ago(order.placedAt),
    order.customer.estate ?? t('checkout.pickup'),
  ].join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        order.customer.name,
        about,
        order.forOther && t(order.forOther.gift ? 'other.gift' : 'other.badge'),
        items,
        formatMoney(order.total),
        t(state.label),
        t(paid.label),
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push(`/order/${order.id}`)}
    >
      <Card border={isNew ? colors.yellow : 'transparent'}>
        <Row>
          <Picture source={avatars.customer} size={36} round={18} />
          <View style={{ flex: 1 }}>
            <Text v="strong">{order.customer.name}</Text>
            <Text v="tiny">{about}</Text>
          </View>
          <Badge label={t(state.label)} tone={state.tone} />
        </Row>
        {order.forOther && (
          <Text v="small" bold color={colors.charcoal}>
            {`${t(order.forOther.gift ? 'other.gift' : 'other.badge')} · ${order.forOther.name}`}
          </Text>
        )}
        <Text v="small" numberOfLines={2}>
          {items}
        </Text>
        <Row>
          <Text v="name" style={{ flex: 1 }}>
            {formatMoney(order.total)}
          </Text>
          <Badge label={t(paid.label)} tone={paid.tone} />
        </Row>
      </Card>
    </Pressable>
  );
}

/** One line for an order that nobody has to answer. */
export function ShopOrderRow({ order }: { order: ShopOrder }) {
  const router = useRouter();
  const state = shopBadge(order.status);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        `#${order.number}`,
        ago(order.placedAt),
        formatMoney(order.total),
        t(state.label),
      ].join(', ')}
      onPress={() => router.push(`/order/${order.id}`)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 64 }}
    >
      <Dot icon={ShoppingBag} color={colors.orangeDeep} size={40} />
      <View style={{ flex: 1 }}>
        <Text v="strong">{`#${order.number}`}</Text>
        <Text v="tiny">{`${ago(order.placedAt)} · ${formatMoney(order.total)}`}</Text>
      </View>
      <Badge label={t(state.label)} tone={state.tone} />
    </Pressable>
  );
}

/** Staff see the tab but not what their role doesn't cover. The server refuses it as well. */
export function NoAccess() {
  const role = useShop().data?.staffRole;
  return (
    <Notice
      icon={Lock}
      title={t('shop.noAccess')}
      body={role && t('shop.noAccessBody', { role: t(`staff.${role}`) })}
    />
  );
}
export { useCan };

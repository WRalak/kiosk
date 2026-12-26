import type { customerOrderSummary } from '@kiosk/validation';
import { formatMoney } from '@kiosk/utilities';
import { useRouter } from 'expo-router';
import { ReceiptText } from '@kiosk/ui/icons';
import { memo, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { z } from 'zod';
import { useSignIn } from '@/components/guest';
import { Bones, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import { Badge, colors, ListScreen, Picture, Screen, Segments, Text } from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { BasketButton } from '@/components/basket-button';
import { countItems, t, type Key } from '@/i18n';
import { CATEGORY_PHOTO, ownPhoto, picture } from '@kiosk/ui/art';
import { useOrders } from '@/lib/data';
import { badge } from '@/lib/order';
import { daysAgo } from '@kiosk/utilities/time';
import { useSession } from '@kiosk/authentication';

type Summary = z.output<typeof customerOrderSummary>;

const OrderRow = memo(function OrderRow({ order }: { order: Summary }) {
  const router = useRouter();
  const { label, tone } = badge(order);
  const cover = picture(order.business.cover);
  const art = ownPhoto([order.business.cover]) ? cover : (CATEGORY_PHOTO[order.business.category] ?? cover);
  const what = order.itemCount === 1 ? order.firstItem : countItems(order.itemCount);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/track/[id]', params: { id: order.id } })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 18,
        backgroundColor: colors.white,
      }}
    >
      {art && <Picture source={art} size={52} />}
      <View style={{ flex: 1 }}>
        <Text v="strong">{order.business.name}</Text>
        {order.recipientName && (
          <Text v="tiny" bold color={colors.charcoal}>
            {t('people.for', { name: order.recipientName })}
          </Text>
        )}
        <Text v="tiny" style={{ marginTop: 2 }}>
          {`#${order.number} · ${what} · ${formatMoney(order.total)}`}
        </Text>
      </View>
      <Badge label={t(label)} tone={tone} />
    </Pressable>
  );
});

export default function Orders() {
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const [view, setView] = useState<'active' | 'past'>('active');
  const active = useOrders('active');
  const past = useOrders('past');
  const query = view === 'active' ? active : past;
  const count = active.data?.orders.length ?? 0;

  const top = (
    <TabHead title={t('orders.title')}>
      <BasketButton />
    </TabHead>
  );
  if (!signedIn)
    return (
      <Screen top={12}>
        {top}
        <Notice
          icon={ReceiptText}
          title={t('orders.guest')}
          action={{ label: t('common.signIn'), go: signIn }}
        />
      </Screen>
    );
  const orders = rowsOf(query, (d) => d.orders);
  // The list is newest first, so each heading sits on the first order under it.
  const headings = new Map<string, Key>();
  if (view === 'past') {
    const [recent, older] = [
      orders.find((o) => daysAgo(o.placedAt) < 7),
      orders.find((o) => daysAgo(o.placedAt) >= 7),
    ];
    if (recent) headings.set(recent.id, 'orders.week');
    if (older) headings.set(older.id, 'orders.older');
  }
  return (
    <ListScreen
      top={12}
      refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}
      header={
        <>
          {top}
          <Segments
            value={view}
            onChange={setView}
            options={[
              {
                key: 'active',
                label: count ? t('orders.activeCount', { n: count }) : t('orders.active'),
              },
              { key: 'past', label: t('orders.past') },
            ]}
          />
        </>
      }
      data={orders}
      row={(o) => {
        const heading = headings.get(o.id);
        return (
          <View style={{ gap: 14 }}>
            {heading && <Text v="h3">{t(heading)}</Text>}
            <OrderRow order={o} />
          </View>
        );
      }}
      empty={
        <NoRows
          query={query}
          bones={<Bones of="row" />}
          none={
            <Notice
              icon={ReceiptText}
              title={t(view === 'active' ? 'orders.none' : 'orders.nonePast')}
              body={t('orders.noneBody')}
            />
          }
        />
      }
    />
  );
}

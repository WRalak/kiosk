import type { customerOrderSummary } from '@kiosk/shared';
import { formatKsh } from '@kiosk/shared';
import { useRouter } from 'expo-router';
import { ReceiptText } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { z } from 'zod';
import { useSignIn } from '@/components/guest';
import { Bones, Loaded, Notice } from '@/components/states';
import { Badge, colors, Picture, Screen, Segments, Text } from '@/components/ui';
import { countItems, t } from '@/i18n';
import { CATEGORY_ART, picture } from '@/lib/art';
import { useOrders } from '@/lib/data';
import { badge } from '@/lib/order';
import { daysAgo } from '@/lib/time';
import { useSession } from '@/stores/session';

type Summary = z.output<typeof customerOrderSummary>;

function OrderRow({ order }: { order: Summary }) {
  const router = useRouter();
  const { label, tone } = badge(order);
  const cover = picture(order.business.cover);
  const art = cover ?? CATEGORY_ART[order.business.category];
  const what = order.itemCount === 1 ? order.firstItem : countItems(order.itemCount);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/customer/track/[id]', params: { id: order.id } })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 18,
        backgroundColor: colors.white,
      }}
    >
      {art && <Picture source={art} size={52} contain={!cover} />}
      <View style={{ flex: 1 }}>
        <Text v="strong">{order.business.name}</Text>
        <Text v="tiny" style={{ marginTop: 2 }}>
          {`#${order.number} · ${what} · ${formatKsh(order.total)}`}
        </Text>
      </View>
      <Badge label={t(label)} tone={tone} />
    </Pressable>
  );
}

export default function Orders() {
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const [view, setView] = useState<'active' | 'past'>('active');
  const active = useOrders('active');
  const past = useOrders('past');
  const query = view === 'active' ? active : past;
  const count = active.data?.orders.length ?? 0;

  return (
    <Screen
      top={18}
      refresh={signedIn ? { busy: query.isRefetching, go: () => void query.refetch() } : undefined}
    >
      <Text v="h1">{t('orders.title')}</Text>
      {signedIn ? (
        <>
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
          <Loaded
            query={query}
            bones={<Bones of="row" />}
            isEmpty={(d) => !d.orders.length}
            empty={
              <Notice
                icon={ReceiptText}
                title={t(view === 'active' ? 'orders.none' : 'orders.nonePast')}
                body={t('orders.noneBody')}
              />
            }
          >
            {(d) => {
              if (view === 'active') return d.orders.map((o) => <OrderRow key={o.id} order={o} />);
              const recent = d.orders.filter((o) => daysAgo(o.placedAt) < 7);
              const older = d.orders.filter((o) => daysAgo(o.placedAt) >= 7);
              return (
                <>
                  {recent.length > 0 && <Text v="h3">{t('orders.week')}</Text>}
                  {recent.map((o) => (
                    <OrderRow key={o.id} order={o} />
                  ))}
                  {older.length > 0 && <Text v="h3">{t('orders.older')}</Text>}
                  {older.map((o) => (
                    <OrderRow key={o.id} order={o} />
                  ))}
                </>
              );
            }}
          </Loaded>
        </>
      ) : (
        <Notice
          icon={ReceiptText}
          title={t('orders.guest')}
          action={{ label: t('common.signIn'), go: signIn }}
        />
      )}
    </Screen>
  );
}

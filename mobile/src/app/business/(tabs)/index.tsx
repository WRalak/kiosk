import { formatKsh } from '@kiosk/utilities';
import { businessHome, businessResponse } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Boxes } from '@/components/icons';
import { Pressable, View } from 'react-native';
import { ShopOrderCard } from '@/components/shop-order';
import { Bones, Loaded, message } from '@/components/states';
import { TrackMap } from '@/components/track';
import { stageText } from '@/lib/stage';
import { Badge, Card, colors, ErrorText, Row, Screen, Stat, Text, Tip, Toggle } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useTracking } from '@/lib/live';
import { useRoleKey, useRoleQuery } from '@/lib/query';
import { useAct, useCan, useShop, useShopOrders } from '@/lib/work';

export default function BusinessHome() {
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey();
  const shop = useShop();
  const home = useRoleQuery(['home'], () => api('GET', '/v1/business/home', businessHome), {
    refetchInterval: 15_000,
  });
  const sees = useCan('orders');
  const orders = useShopOrders();
  const live = home.data?.liveOrder;
  const track = useTracking(live?.id, Boolean(live));
  const open = useAct(
    (on: boolean) => api('POST', '/v1/business/open', businessResponse, { open: on }),
    ['shop', 'home'],
    (next) => client.setQueryData(key('shop'), next),
  );
  const waiting = (orders.data?.orders ?? []).filter((o) => o.status === 'pending');
  return (
    <Screen
      top={18}
      refresh={{
        busy: home.isRefetching && !home.isPending,
        go: () => void client.invalidateQueries({ queryKey: key() }),
      }}
    >
      <Loaded query={shop} bones={<Bones of="row" count={4} />}>
        {(s) => {
          const on = open.isPending ? open.variables : s.open;
          const paused = s.status === 'suspended';
          return (
            <>
              <View>
                <Text v="small">{`${t(`staff.${s.staffRole}`)} · ${s.estate}`}</Text>
                <Text v="h1">{s.name}</Text>
              </View>
              {paused ? (
                <Card tint={colors.redTint}>
                  <Text v="strong">{t('shop.suspended')}</Text>
                  <Text v="small" color={colors.charcoal}>
                    {t('shop.suspendedBody')}
                  </Text>
                </Card>
              ) : (
                <Card tint={on ? colors.greenTint : colors.sand}>
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Text v="strong">{t(on ? 'shop.open' : 'shop.closed')}</Text>
                      <Text v="tiny">
                        {on ? t('shop.openUntil', { time: s.closesAt }) : t('shop.closedNote')}
                      </Text>
                    </View>
                    <Toggle on={on} label={t('shop.open')} onChange={(next) => open.mutate(next)} />
                  </Row>
                </Card>
              )}
            </>
          );
        }}
      </Loaded>
      {open.error && <ErrorText>{message(open.error)}</ErrorText>}
      <Row style={{ alignItems: 'stretch' }}>
        <Stat label={t('shop.ordersToday')} value={String(home.data?.ordersToday ?? '–')} />
        {home.data?.salesToday !== null && (
          <Stat label={t('shop.salesToday')} value={home.data ? formatKsh(home.data.salesToday!) : '–'} />
        )}
        <Stat label={t('shop.waiting')} value={String(home.data?.waiting ?? '–')} />
      </Row>
      {live && track && track.stage !== 'none' && track.stage !== 'delivered' && (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/business/order/${live.id}`)}>
          <Card>
            <Row>
              <Text v="name" style={{ flex: 1 }}>
                {t('shop.live', { number: live.number })}
              </Text>
            </Row>
            <TrackMap tracking={track} viewer="business" />
            <Text v="small">
              {[live.rider, live.plate, stageText(track, 'business')].filter(Boolean).slice(0, 2).join(' · ')}
            </Text>
          </Card>
        </Pressable>
      )}
      {(home.data?.lowStock ?? 0) > 0 && (
        <Pressable accessibilityRole="button" onPress={() => router.push('/business/inventory')}>
          <Tip icon={Boxes} tint={colors.orangeTint}>
            {t('shop.lowStock', { n: home.data!.lowStock })}
          </Tip>
        </Pressable>
      )}
      {sees && (
        <>
          <Row>
            <Text v="h3" style={{ flex: 1 }}>
              {t('shop.newOrders')}
            </Text>
            {waiting.length > 0 && <Badge tone="yellow" label={t('shop.nWaiting', { n: waiting.length })} />}
          </Row>
          <Loaded
            query={orders}
            bones={<Bones of="row" count={2} />}
            isEmpty={() => waiting.length === 0}
            empty={<Text>{t('shop.noneWaiting')}</Text>}
          >
            {() => waiting.map((o) => <ShopOrderCard key={o.id} order={o} />)}
          </Loaded>
        </>
      )}
    </Screen>
  );
}

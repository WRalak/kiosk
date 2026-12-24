import { formatMoney } from '@kiosk/utilities';
import { businessHome, businessResponse } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Boxes, Calculator, Eye, EyeOff } from '@kiosk/ui/icons';
import { useSession } from '@kiosk/authentication';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ShopOrderCard } from '@/components/shop-order';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import { stageText } from '@kiosk/ui/stage';
import {
  Badge,
  Card,
  colors,
  ErrorText,
  Hero,
  IconButton,
  Row,
  Screen,
  Stat,
  Text,
  Tip,
  Toggle,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useTracking } from '@kiosk/api-client/live';
import { useLoad } from '@kiosk/api-client/query';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShop, useShopOrders } from '@/lib/work';

export default function BusinessHome() {
  const router = useRouter();
  const me = useSession((s) => s.me);
  // For when a customer can see the phone.
  const [hidden, setHidden] = useState(false);
  const client = useQueryClient();
  const shop = useShop();
  const home = useLoad(['home'], () => api('GET', '/v1/business/home', businessHome), {
    refetchInterval: 15_000,
  });
  const sees = useCan('orders');
  const orders = useShopOrders();
  const live = home.data?.liveOrder;
  const track = useTracking(live?.id, Boolean(live));
  const open = useAct(
    (on: boolean) => api('POST', '/v1/business/open', businessResponse, { open: on }),
    ['shop', 'home'],
    (next) => client.setQueryData(['shop'], next),
  );
  const waiting = (orders.data?.orders ?? []).filter((o) => o.status === 'pending');
  return (
    <Screen
      top={0}
      dark={shop.data !== undefined}
      refresh={{
        busy: home.isRefetching && !home.isPending,
        go: () => void client.invalidateQueries({ queryKey: [] }),
      }}
    >
      <Loaded
        query={shop}
        bones={
          <View style={{ paddingTop: 18, gap: 12 }}>
            <Bones of="row" count={4} />
          </View>
        }
      >
        {(s) => {
          const on = open.isPending ? open.variables : s.open;
          const paused = s.status === 'suspended';
          return (
            <>
              <Hero>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Text v="small" color={colors.line}>
                      {t('shop.hello', { name: me?.name.split(' ')[0] ?? '' })}
                    </Text>
                    <Text v="h2" color={colors.white}>
                      {s.name}
                    </Text>
                    <Text v="small" color={colors.line}>{`${t(`staff.${s.staffRole}`)} · ${s.estate}`}</Text>
                  </View>
                  {s.permissions.includes('sales') && (
                    <IconButton
                      icon={Calculator}
                      size={20}
                      label={t('day.title')}
                      onPress={() => router.push('/day')}
                    />
                  )}
                </Row>
                {home.data?.salesToday !== null && (
                  <Card tint={colors.yellow} gap={2}>
                    <Row>
                      <Text v="small" color={colors.charcoal} style={{ flex: 1 }}>
                        {t('shop.salesToday')}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t(hidden ? 'shop.show' : 'shop.hide')}
                        hitSlop={14}
                        onPress={() => setHidden(!hidden)}
                      >
                        {hidden ? (
                          <EyeOff size={20} color={colors.charcoal} />
                        ) : (
                          <Eye size={20} color={colors.charcoal} />
                        )}
                      </Pressable>
                    </Row>
                    <Text v="display">
                      {hidden ? '••••' : home.data ? formatMoney(home.data.salesToday!) : '–'}
                    </Text>
                  </Card>
                )}
              </Hero>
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
        <Stat label={t('shop.waiting')} value={String(home.data?.waiting ?? '–')} />
      </Row>
      {live && track && track.stage !== 'none' && track.stage !== 'delivered' && (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/order/${live.id}`)}>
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
        <Pressable accessibilityRole="button" onPress={() => router.push('/inventory')}>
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

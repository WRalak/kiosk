import { AskWhy } from '@kiosk/authentication/problems';
import { formatMoney } from '@kiosk/utilities';
import { businessHome, businessResponse } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Boxes,
  ChartColumn,
  CircleCheck,
  Eye,
  EyeOff,
  Package,
  ReceiptText,
  ShoppingCart,
  Truck,
} from '@kiosk/ui/icons';
import { adminColors, categoryColors } from '@kiosk/design-tokens';
import { Logo } from '@kiosk/ui/logo';
import { Cover } from '@kiosk/ui/product';
import { useState } from 'react';
import { View } from 'react-native';
import { AlertsCard } from '@kiosk/authentication/alerts';
import { ShopState } from '@/components/shop-state';
import { ShopOrderCard, ShopOrderRow } from '@/components/shop-order';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import { stageText } from '@kiosk/ui/stage';
import {
  Button,
  Card,
  colors,
  Divider,
  ErrorText,
  Heading,
  IconButton,
  Press,
  Row,
  Screen,
  Text,
  Tile,
  Tip,
} from '@kiosk/ui';
import { openingText } from '@kiosk/ui/hours';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useTracking } from '@kiosk/api-client/live';
import { useLoad } from '@kiosk/api-client/query';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShop, useShopOrders } from '@/lib/work';

/** On the dark card, without a box of their own. */
const plain = { backgroundColor: 'transparent', borderBottomWidth: 0 } as const;

export default function BusinessHome() {
  const router = useRouter();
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
  const reopen = useAct(
    () => api('POST', '/v1/business/reopen', businessResponse, {}),
    ['shop', 'home'],
    (next) => client.setQueryData(['shop'], next),
  );
  const waiting = (orders.data?.orders ?? []).filter((o) => o.status === 'pending');
  const recent = (orders.data?.orders ?? []).filter((o) => o.status !== 'pending').slice(0, 4);
  const stocks = useCan('products');
  return (
    <Screen
      head={{
        color: colors.yellow,
        body: (
          <>
            <Row style={{ justifyContent: 'space-between' }}>
              <Logo size={40} />
              <ShopState />
            </Row>
            <Loaded
              query={shop}
              bones={
                <View style={{ gap: 12 }}>
                  <Bones of="row" count={4} />
                </View>
              }
            >
              {(s) => {
                const suspended = s.hours.status === 'suspended';
                return (
                  <>
                    <Card>
                      <Row gap={12}>
                        <View style={{ width: 56 }}>
                          <Cover business={s} height={56} round={28} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text v="h2" numberOfLines={2}>
                            {s.name}
                          </Text>
                          <Text v="small">{`${t(`staff.${s.staffRole}`)} · ${s.estate}`}</Text>
                        </View>
                      </Row>
                      <Text color={colors.charcoal}>
                        {suspended ? t('shop.suspendedBody') : openingText(s.hours)}
                      </Text>
                      {suspended && s.staffRole === 'owner' && <AskWhy />}
                      {!suspended && s.permissions.includes('profile') && (
                        <Row style={{ alignItems: 'stretch' }}>
                          {s.hours.pause && (
                            <Button
                              small
                              kind="green"
                              style={{ flex: 1 }}
                              label={t('hoursPage.reopen')}
                              busy={reopen.isPending}
                              onPress={() => reopen.mutate()}
                            />
                          )}
                          <Button
                            small
                            kind="outline"
                            style={{ flex: 1 }}
                            label={t(s.hours.accepting ? 'hoursPage.stop' : 'shop.hours')}
                            onPress={() => router.push('/hours')}
                          />
                        </Row>
                      )}
                    </Card>
                    {home.data?.salesToday !== null && (
                      <Card tint={adminColors.navy} pad={18}>
                        <Row gap={6}>
                          <Press
                            disabled={!s.permissions.includes('sales')}
                            onPress={() => router.push('/day')}
                            style={{ flex: 1, gap: 2 }}
                          >
                            <Text v="strong" color={colors.white}>
                              {t('shop.salesToday')}
                            </Text>
                            <Text v="display" color={colors.white} numberOfLines={1} adjustsFontSizeToFit>
                              {hidden ? '••••' : home.data ? formatMoney(home.data.salesToday!) : '–'}
                            </Text>
                          </Press>
                          <IconButton
                            icon={hidden ? EyeOff : Eye}
                            size={20}
                            label={t(hidden ? 'shop.show' : 'shop.hide')}
                            color={colors.yellow}
                            style={plain}
                            onPress={() => setHidden(!hidden)}
                          />
                          {s.permissions.includes('sales') && (
                            <IconButton
                              icon={ChartColumn}
                              size={34}
                              label={t('day.title')}
                              color={colors.yellow}
                              style={plain}
                              onPress={() => router.push('/day')}
                            />
                          )}
                        </Row>
                      </Card>
                    )}
                  </>
                );
              }}
            </Loaded>
          </>
        ),
      }}
      refresh={{
        busy: home.isRefetching && !home.isPending,
        go: () => void client.invalidateQueries({ queryKey: [] }),
      }}
    >
      {reopen.error && <ErrorText>{message(reopen.error)}</ErrorText>}
      {orders && <AlertsCard />}
      {/* First on the page: somebody is waiting for an answer. */}
      {waiting.length > 0 && (
        <>
          <Heading title={t('shop.newOrders')} count={waiting.length} />
          {waiting.map((o) => (
            <ShopOrderCard key={o.id} order={o} />
          ))}
        </>
      )}
      <Row gap={8} style={{ alignItems: 'stretch' }}>
        <Tile
          icon={ShoppingCart}
          color={categoryColors.electronics}
          value={String(home.data?.waiting ?? '–')}
          label={t('shop.newOrders')}
          onPress={() => router.navigate('/orders?stage=new')}
        />
        <Tile
          icon={CircleCheck}
          color={colors.green}
          value={String(home.data?.preparing ?? '–')}
          label={t('status.preparing')}
          onPress={() => router.navigate('/orders?stage=preparing')}
        />
        <Tile
          icon={Truck}
          color={categoryColors.fashion}
          value={String(home.data?.outNow ?? '–')}
          label={t('shop.outNow')}
          onPress={() => router.navigate('/orders?stage=ready')}
        />
        <Tile
          icon={ReceiptText}
          color={categoryColors.hardware}
          value={String(home.data?.ordersToday ?? '–')}
          label={t('shop.ordersToday')}
          onPress={() => router.navigate('/orders?stage=done')}
        />
      </Row>
      {live && track && track.stage !== 'none' && track.stage !== 'delivered' && (
        <Press accessibilityRole="button" onPress={() => router.push(`/order/${live.id}`)}>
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
        </Press>
      )}
      {(home.data?.lowStock ?? 0) > 0 && (
        <Press accessibilityRole="button" onPress={() => router.push('/inventory')}>
          <Tip icon={Boxes} tint={colors.orangeTint}>
            {t('shop.lowStock', { n: home.data!.lowStock })}
          </Tip>
        </Press>
      )}
      {sees && (
        <Loaded query={orders} bones={<Bones of="row" count={3} />}>
          {() => (
            <>
              {!waiting.length && <Text>{t('shop.noneWaiting')}</Text>}
              {recent.length > 0 && (
                <>
                  <Heading title={t('shop.recent')} onAll={() => router.navigate('/orders')} />
                  <Card pad={0} gap={0}>
                    {recent.map((o, i) => (
                      <View key={o.id}>
                        {i > 0 && <Divider />}
                        <ShopOrderRow order={o} />
                      </View>
                    ))}
                  </Card>
                </>
              )}
            </>
          )}
        </Loaded>
      )}
      {stocks && (
        <Button
          kind="yellow"
          icon={Package}
          label={t('shop.manage')}
          onPress={() => router.navigate('/products')}
        />
      )}
    </Screen>
  );
}

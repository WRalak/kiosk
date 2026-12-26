import { ReceiptText } from '@kiosk/ui/icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { NoAccess, ShopOrderCard, stageOf, type Stage } from '@/components/shop-order';
import { Bones, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import { ListScreen, Screen, Segments } from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { ShopState } from '@/components/shop-state';
import { t } from '@/i18n';
import { useCan, useShop, useShopOrders } from '@/lib/work';

const TABS: Stage[] = ['new', 'preparing', 'ready', 'done'];

export default function BusinessOrders() {
  const shop = useShop();
  const allowed = useCan('orders');
  const orders = useShopOrders();
  const router = useRouter();
  // In the address, so that the figures on the dashboard open the right one.
  const asked = useLocalSearchParams<{ stage?: string }>().stage;
  const stage = TABS.find((s) => s === asked) ?? 'new';
  const all = rowsOf(orders, (d) => d.orders);
  const count = (s: Stage) => all.filter((o) => stageOf(o) === s).length;
  const refresh = { busy: orders.isRefetching && !orders.isPending, go: () => void orders.refetch() };
  const top = (
    <TabHead title={t('orders.title')}>
      <ShopState />
    </TabHead>
  );
  if (shop.data && !allowed)
    return (
      <Screen top={12} refresh={refresh}>
        {top}
        <NoAccess />
      </Screen>
    );
  return (
    <ListScreen
      top={12}
      refresh={refresh}
      header={
        <>
          {top}
          <Segments
            value={stage}
            onChange={(next) => router.setParams({ stage: next })}
            options={TABS.map((key) => ({
              key,
              label: t(`shopOrder.tab.${key}`),
              ...(key !== 'done' && { count: count(key) }),
            }))}
          />
        </>
      }
      data={all.filter((o) => stageOf(o) === stage)}
      row={(o) => <ShopOrderCard order={o} />}
      empty={
        <NoRows
          query={orders}
          bones={<Bones of="row" count={4} />}
          none={
            <Notice icon={ReceiptText} title={t(`shopOrder.none.${stage}`)} body={t('shopOrder.noneBody')} />
          }
        />
      }
    />
  );
}

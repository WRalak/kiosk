import { ReceiptText } from '@/components/icons';
import { useState } from 'react';
import { NoAccess, ShopOrderCard, stageOf, type Stage } from '@/components/shop-order';
import { Bones, NoRows, Notice, rowsOf } from '@/components/states';
import { ListScreen, Screen, Segments, Text } from '@/components/ui';
import { t } from '@/i18n';
import { useCan, useShop, useShopOrders } from '@/lib/work';

export default function BusinessOrders() {
  const shop = useShop();
  const allowed = useCan('orders');
  const orders = useShopOrders();
  const [stage, setStage] = useState<Stage>('new');
  const all = rowsOf(orders, (d) => d.orders);
  const count = (s: Stage) => all.filter((o) => stageOf(o) === s).length;
  const label = (s: Stage) => {
    const n = s === 'done' ? 0 : count(s);
    return n ? `${t(`shopOrder.tab.${s}`)} ${n}` : t(`shopOrder.tab.${s}`);
  };
  const refresh = { busy: orders.isRefetching && !orders.isPending, go: () => void orders.refetch() };
  const top = <Text v="h1">{t('orders.title')}</Text>;
  if (shop.data && !allowed)
    return (
      <Screen top={18} refresh={refresh}>
        {top}
        <NoAccess />
      </Screen>
    );
  return (
    <ListScreen
      top={18}
      refresh={refresh}
      header={
        <>
          {top}
          <Segments
            value={stage}
            onChange={setStage}
            options={(['new', 'preparing', 'ready', 'done'] as const).map((key) => ({
              key,
              label: label(key),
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

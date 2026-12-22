import { ReceiptText } from 'lucide-react-native';
import { useState } from 'react';
import { NoAccess, ShopOrderCard, stageOf, type Stage } from '@/components/shop-order';
import { Bones, Loaded, Notice } from '@/components/states';
import { Screen, Segments, Text } from '@/components/ui';
import { t } from '@/i18n';
import { useCan, useShop, useShopOrders } from '@/lib/work';

export default function BusinessOrders() {
  const shop = useShop();
  const allowed = useCan('orders');
  const orders = useShopOrders();
  const [stage, setStage] = useState<Stage>('new');
  const all = orders.data?.orders ?? [];
  const count = (s: Stage) => all.filter((o) => stageOf(o) === s).length;
  const label = (s: Stage) => {
    const n = s === 'done' ? 0 : count(s);
    return n ? `${t(`shopOrder.tab.${s}`)} ${n}` : t(`shopOrder.tab.${s}`);
  };
  return (
    <Screen
      top={18}
      refresh={{ busy: orders.isRefetching && !orders.isPending, go: () => void orders.refetch() }}
    >
      <Text v="h1">{t('orders.title')}</Text>
      {shop.data && !allowed ? (
        <NoAccess />
      ) : (
        <>
          <Segments
            value={stage}
            onChange={setStage}
            options={(['new', 'preparing', 'ready', 'done'] as const).map((key) => ({
              key,
              label: label(key),
            }))}
          />
          <Loaded
            query={orders}
            bones={<Bones of="row" count={4} />}
            isEmpty={() => count(stage) === 0}
            empty={
              <Notice
                icon={ReceiptText}
                title={t(`shopOrder.none.${stage}`)}
                body={t('shopOrder.noneBody')}
              />
            }
          >
            {() => all.filter((o) => stageOf(o) === stage).map((o) => <ShopOrderCard key={o.id} order={o} />)}
          </Loaded>
        </>
      )}
    </Screen>
  );
}

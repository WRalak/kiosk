import { adminLive, adminOrders } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { rightNow } from '@/lib/format';
import { Live } from '@/ui/live';
import { OrdersTable } from '@/ui/orders';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Live deliveries' };

export default async function LiveDeliveries() {
  const me = await whoAmI();
  const map = me.powers.includes('locate');
  const [live, active] = await Promise.all([
    map ? load('/live', adminLive) : null,
    map ? null : load('/orders?view=on_the_way', adminOrders),
  ]);
  return (
    <>
      <Head
        title="Live deliveries"
        note={
          live
            ? `${live.deliveries.length} on delivery, ${live.waiting.length} waiting for a rider, ${live.failed.length} failed today`
            : 'Orders a rider has collected'
        }
      >
        {!live && <Updates />}
      </Head>
      {live && <Live live={live} asOf={rightNow()} mayReveal={me.powers.includes('reveal')} height={380} />}
      {active && <OrdersTable rows={active.rows} empty="Nothing is on the way." />}
    </>
  );
}

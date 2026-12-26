import { adminLive, adminNow, adminOrders } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { rightNow } from '@/lib/format';
import { Live } from '@/ui/live';
import { Figures, LIVE_FIGURES, Problems, Switcher } from '@/ui/now';
import { OrdersTable } from '@/ui/orders';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Live command centre' };

export default async function LiveOperations() {
  const me = await whoAmI();
  const map = me.powers.includes('locate');
  // Without the map the orders are still theirs to watch, and a role without orders is refused by the API.
  const [now, live, active] = await Promise.all([
    load('/now', adminNow),
    map ? load('/live', adminLive) : null,
    map ? null : load('/orders?view=progress', adminOrders),
  ]);
  return (
    <>
      <Head title="Live command centre" note="Deliveries, riders and orders as they happen">
        {!live && <Updates />}
        <Switcher me={me} at="/live" />
      </Head>
      <Problems problems={now.problems} most={6} />
      <Figures me={me} figures={now.figures} only={LIVE_FIGURES} />
      {live && (
        <Live
          live={live}
          asOf={rightNow()}
          orders={now.orders}
          mayReveal={me.powers.includes('reveal')}
          height={620}
        />
      )}
      {active && (
        <>
          <p className="card mb-4 text-muted">
            The map shows where riders are, which your role can’t see. These are the active orders.
          </p>
          <OrdersTable rows={active.rows} empty="No active orders." />
        </>
      )}
    </>
  );
}

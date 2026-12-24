import { adminLive, adminOrders, adminOverview } from '@kiosk/validation';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { change, ksh, SECTIONS, weekday, whole } from '@/lib/format';
import { Bars } from '@/ui/bars';
import { Live } from '@/ui/live';
import { OrdersTable } from '@/ui/orders';
import { Export, Head, Section, Stat, Stats } from '@/ui/parts';

export default async function Overview() {
  const me = await whoAmI();
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  const now = new Date();
  const [o, live, orders] = await Promise.all([
    load('/overview', adminOverview),
    may('orders') || may('riders') ? load('/live', adminLive) : null,
    may('orders') ? load('/orders', adminOrders) : null,
  ]);
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', timeZone: 'Africa/Nairobi' }).format(now),
  );
  const last = new Date(now.getTime() - 7 * 86_400_000).toLocaleDateString('en-KE', {
    weekday: 'short',
    timeZone: 'Africa/Nairobi',
  });
  const against = (a: number, b: number) => {
    const c = change(a, b);
    return c ? `${c} vs last ${last}` : 'No figure for last week';
  };
  return (
    <>
      <Head
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, Mombasa`}
        note={weekday(now)}
      >
        {may('reports') && <Export report="orders_by_estate" label="Download report" />}
      </Head>
      <Stats>
        <Stat
          label="Orders today"
          value={whole(o.ordersToday)}
          note={against(o.ordersToday, o.ordersLastWeek)}
          tone={!o.ordersLastWeek ? 'grey' : o.ordersToday >= o.ordersLastWeek ? 'green' : 'orange'}
        />
        <Stat
          label="GMV today"
          value={ksh(o.gmvToday)}
          note={against(o.gmvToday, o.gmvLastWeek)}
          tone={!o.gmvLastWeek ? 'grey' : o.gmvToday >= o.gmvLastWeek ? 'green' : 'orange'}
        />
        <Stat label="Riders online" value={o.ridersOnline} note={`${o.ridersBusy} on delivery`} tone="navy" />
        <Stat
          label="Waiting for approval"
          value={o.approvalsWaiting}
          note={o.approvalsLate ? `${o.approvalsLate} over 24 h` : 'None over 24 h'}
          tone={o.approvalsLate ? 'orange' : 'green'}
        />
      </Stats>
      <div className="mb-5 grid gap-3 lg:grid-cols-[3fr_2fr]">
        <div className="card">
          <h2 className="mb-3">Orders by hour</h2>
          <Bars
            name="orders today"
            data={o.byHour.map((h) => ({ label: String(h.hour).padStart(2, '0'), value: h.orders }))}
          />
        </div>
        <div className="card">
          <h2 className="mb-3">Needs attention</h2>
          {o.attention.length ? (
            <ul className="space-y-3">
              {o.attention.map((a) => (
                <li key={a.title} className="flex gap-3">
                  <TriangleAlert size={18} className="mt-0.5 shrink-0 text-orange-text" aria-hidden />
                  <div>
                    {may(a.section) ? (
                      <Link className="font-semibold hover:underline" href={SECTIONS[a.section].path}>
                        {a.title}
                      </Link>
                    ) : (
                      <span className="font-semibold">{a.title}</span>
                    )}
                    <p className="text-[13px] text-muted">{a.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">Nothing is waiting for a person.</p>
          )}
        </div>
      </div>
      {live && <Live deliveries={live.deliveries} />}
      {orders && (
        <Section
          title="Latest orders"
          action={
            <Link className="link" href="/orders">
              See all
            </Link>
          }
        >
          <OrdersTable rows={orders.rows.slice(0, 6)} empty="No orders yet." />
        </Section>
      )}
    </>
  );
}

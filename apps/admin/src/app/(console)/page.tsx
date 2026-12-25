import {
  adminHealth,
  adminLive,
  adminNow,
  adminPulse,
  adminSalesBoard,
  type PulseMetric,
} from '@kiosk/validation';
import { here } from '@kiosk/shared-types';
import { load, mayLoad, whoAmI } from '@/lib/api';
import { change, ksh, roleLabel, SECTIONS, shortDay, weekday, whole } from '@/lib/format';
import { TopCategories } from '@/ui/categories';
import { Live } from '@/ui/live';
import { Figures, HealthCard, Lines, Problems, Switcher } from '@/ui/now';
import { OrderFeed } from '@/ui/order-feed';
import { Head } from '@/ui/parts';
import { Trend } from '@/ui/trend';
import { Updates } from '@/ui/updates';

const against = (m: PulseMetric) => {
  const [now, was] = [m.week, m.weekBefore];
  const c = now !== null && was !== null ? change(now, was) : null;
  return (
    <>
      {m.money ? ksh(now ?? m.now) : whole(now ?? m.now)}
      <span className="block text-xs font-normal text-muted">
        {c ? `${c} on last week` : 'Nothing to compare'}
      </span>
    </>
  );
};

export default async function Executive() {
  const me = await whoAmI();
  const map =
    me.powers.includes('locate') && ['riders', 'orders'].some((s) => me.sections.includes(s as 'riders'));
  const [now, pulse, live, health, sales] = await Promise.all([
    load('/now', adminNow),
    load('/overview', adminPulse),
    map ? mayLoad('/live', adminLive) : null,
    me.sections.includes('health') ? mayLoad('/health', adminHealth) : null,
    me.sections.includes('growth') ? mayLoad('/boards/sales?days=7', adminSalesBoard) : null,
  ]);
  const metrics = (keys: string[]) =>
    keys.flatMap((k) => {
      const m = pulse.metrics.find((x) => x.key === k);
      return m ? [[m.label, against(m)] as [string, ReturnType<typeof against>]] : [];
    });
  const money = metrics(['gmv', 'revenue', 'margin']);
  const growth = metrics(['orders', 'completed', 'customers', 'joined']);
  return (
    <>
      <Head
        title={`${roleLabel(me.role)} dashboard`}
        note={`${here().name} right now · ${weekday(new Date(now.at))}`}
      >
        {!live && <Updates />}
        <Switcher me={me} at="/" />
      </Head>
      <Figures me={me} figures={now.figures} />
      {live ? (
        <Live
          live={live}
          orders={now.orders}
          mayReveal={me.powers.includes('reveal')}
          lists={false}
          aside={<Problems problems={now.problems} most={5} narrow />}
        />
      ) : (
        <>
          <Problems problems={now.problems} most={4} />
          {now.orders && (
            <div className="mb-5">
              <OrderFeed orders={now.orders} />
            </div>
          )}
        </>
      )}
      <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-4">
        {money.length > 0 && (
          <Lines
            title="Money this week"
            note="Monday until now, against the same days last week"
            rows={money}
            open={me.sections.includes('finance') && ['/finance/overview', 'Financial control']}
          >
            {sales?.byDay.some((d) => d.gmv > 0) && (
              <Trend
                name="Delivered sales, last 7 days"
                data={sales.byDay.map((d) => ({ label: shortDay(d.day), value: d.gmv }))}
              />
            )}
          </Lines>
        )}
        {growth.length > 0 && (
          <Lines
            title="Growth this week"
            note="Monday until now, against the same days last week"
            rows={growth}
            open={['/pulse', 'Against other days']}
          />
        )}
        {health && <HealthCard board={health.board} path={SECTIONS.health.path} />}
        {sales && <TopCategories rows={sales.byCategory} />}
      </div>
    </>
  );
}

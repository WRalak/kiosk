import { adminHealth, adminLive, adminNow, adminPulse, type PulseMetric } from '@kiosk/validation';
import { here } from '@kiosk/shared-types';
import { load, mayLoad, whoAmI } from '@/lib/api';
import { change, ksh, SECTIONS, weekday, whole } from '@/lib/format';
import { Live } from '@/ui/live';
import { Figures, HEALTH, Lines, Problems, Switcher } from '@/ui/now';
import { OrderFeed } from '@/ui/order-feed';
import { Chip, Head } from '@/ui/parts';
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
  const [now, pulse, live, health] = await Promise.all([
    load('/now', adminNow),
    load('/overview', adminPulse),
    map ? mayLoad('/live', adminLive) : null,
    me.sections.includes('health') ? mayLoad('/health', adminHealth) : null,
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
      <Head title={`${here().name} right now`} note={weekday(new Date(now.at))}>
        {!live && <Updates />}
        <Switcher me={me} at="/" />
      </Head>
      <Problems problems={now.problems} most={4} />
      <Figures me={me} figures={now.figures} />
      {live ? (
        <Live live={live} orders={now.orders} mayReveal={me.powers.includes('reveal')} lists={false} />
      ) : (
        now.orders && (
          <div className="mb-5">
            <OrderFeed orders={now.orders} />
          </div>
        )
      )}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        {money.length > 0 && (
          <Lines
            title="Money this week"
            note="Monday until now, against the same days last week"
            rows={money}
            open={me.sections.includes('finance') && ['/finance/overview', 'Financial control']}
          />
        )}
        {growth.length > 0 && (
          <Lines
            title="Growth this week"
            note="Monday until now, against the same days last week"
            rows={growth}
            open={['/pulse', 'Against other days']}
          />
        )}
        {health && (
          <Lines
            title="Platform health"
            open={[SECTIONS.health.path, 'System health']}
            rows={health.board.map((b) => [
              b.name,
              <span key="s" title={b.detail}>
                <Chip tone={HEALTH[b.state][1]}>{HEALTH[b.state][0]}</Chip>
              </span>,
            ])}
          />
        )}
      </div>
    </>
  );
}

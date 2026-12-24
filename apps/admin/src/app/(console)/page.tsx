import { adminFeed, adminPulse, type PulseMetric } from '@kiosk/validation';
import { here } from '@kiosk/shared-types';
import { localTime } from '@kiosk/utilities';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, change, ksh, SECTIONS, weekday, whole } from '@/lib/format';
import { Compare } from '@/ui/compare';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { Record } from '@/ui/record';
import { Refresh } from '@/ui/refresh';

const GROUPS: [string, string[]][] = [
  ['Orders', ['orders', 'completed', 'open', 'cancelled', 'failed']],
  ['Money', ['gmv', 'revenue', 'margin', 'unpaid']],
  ['People', ['customers', 'businesses', 'riders', 'joined', 'applied']],
  ['Waiting for staff', ['shops_waiting', 'riders_waiting', 'tickets']],
];

function Against({ m, was }: { m: PulseMetric; was: number | null }) {
  if (was === null) return <td className="num text-muted">–</td>;
  const c = change(m.now, was);
  const better = m.good === 'neither' || m.now === was ? null : m.now > was === (m.good === 'up');
  return (
    <td className="num">
      {m.money ? ksh(Math.round(was)) : whole(Math.round(was * 10) / 10)}
      <span
        className={`ml-2 inline-block w-14 text-xs font-semibold ${better === null || !c ? 'text-muted' : better ? 'text-green-dark' : 'text-red'}`}
      >
        {m.now === was ? 'same' : (c ?? 'from 0')}
      </span>
    </td>
  );
}

export default async function Pulse() {
  const [me, p, feed] = await Promise.all([
    whoAmI(),
    load('/overview', adminPulse),
    load('/feed', adminFeed),
  ]);
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  const hour = localTime(new Date(p.at)).getUTCHours();
  const placed = GROUPS.flatMap(([, keys]) => keys);
  const groups: [string, PulseMetric[]][] = [
    ...GROUPS.map(([name, keys]): [string, PulseMetric[]] => [
      name,
      keys.flatMap((k) => p.metrics.find((m) => m.key === k) ?? []),
    ]),
    ['Other', p.metrics.filter((m) => !placed.includes(m.key))],
  ];
  return (
    <>
      <Refresh seconds={30} />
      <Head title={`${here().name} today`} note={`${weekday(new Date(p.at))}. Updates every 30 seconds.`} />
      <section aria-label="Problems" className="mb-5">
        {p.alerts.length ? (
          <ul className="card divide-y divide-line border-red py-1">
            {p.alerts.map((a) => {
              const Icon = a.level === 'critical' ? CircleAlert : TriangleAlert;
              return (
                <li key={a.title} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
                  <Icon
                    size={18}
                    aria-hidden
                    className={`mt-0.5 shrink-0 ${a.level === 'critical' ? 'text-red' : 'text-orange-text'}`}
                  />
                  <div className="min-w-60 flex-1">
                    <p className="font-semibold">
                      {a.level === 'critical' ? 'Critical: ' : ''}
                      {a.title}
                    </p>
                    <p className="text-[13px] text-muted">{a.detail}</p>
                    {a.records.length > 0 && (
                      <p className="mt-1 flex flex-wrap gap-x-3 text-[13px]">
                        {a.records.map((r) => (
                          <Record key={r.kind + r.id} kind={r.kind} id={r.id}>
                            {r.label}
                          </Record>
                        ))}
                      </p>
                    )}
                  </div>
                  <span className="text-[13px] whitespace-nowrap text-muted">{ago(a.since)}</span>
                  {may(a.section) && (
                    <Link className="btn btn-small" href={SECTIONS[a.section].path}>
                      Open {SECTIONS[a.section].label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card flex items-center gap-3 font-semibold">
            <Chip tone="green">Operating normally</Chip>
            <span className="font-normal text-muted">Nothing KIOSK watches has gone wrong.</span>
          </p>
        )}
      </section>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,2fr)]">
        <div>
          <Section title="Now, against before" note="Each comparison is up to this same time of day.">
            <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Figures">
              <table className="table">
                <thead>
                  <tr>
                    {['', '#Now', '#Yesterday', '#7-day average', '#Last week', '#Last month'].map((c) => (
                      <th key={c} scope="col" className={c.startsWith('#') ? 'num' : undefined}>
                        {c.replace('#', '')}
                      </th>
                    ))}
                  </tr>
                </thead>
                {groups.map(
                  ([name, rows]) =>
                    rows.length > 0 && (
                      <tbody key={name}>
                        <tr>
                          <th
                            scope="rowgroup"
                            colSpan={6}
                            className="bg-surface py-1.5 text-xs font-semibold text-muted"
                          >
                            {name}
                          </th>
                        </tr>
                        {rows.map((m) => (
                          <tr key={m.key}>
                            <th
                              scope="row"
                              className="bg-white text-[13px] font-semibold text-ink"
                              title={m.help}
                            >
                              {may(m.section) ? (
                                <Link className="hover:underline" href={SECTIONS[m.section].path}>
                                  {m.label}
                                </Link>
                              ) : (
                                m.label
                              )}
                            </th>
                            <td className="num text-base font-extrabold">
                              {m.money ? ksh(m.now) : whole(m.now)}
                            </td>
                            <Against m={m} was={m.yesterday} />
                            <Against m={m} was={m.weekAverage} />
                            <Against m={m} was={m.lastWeek} />
                            <Against m={m} was={m.lastMonth} />
                          </tr>
                        ))}
                      </tbody>
                    ),
                )}
              </table>
            </div>
            <details className="mt-2">
              <summary className="link text-[13px]">How each figure is counted</summary>
              <dl className="card mt-2 grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
                {p.metrics.map((m) => (
                  <div key={m.key}>
                    <dt className="font-semibold">{m.label}</dt>
                    <dd className="text-muted">{m.help}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </Section>
          <Section title="Orders by hour">
            <div className="card">
              <Compare
                label="Hour"
                names={['Today', 'Same day last week']}
                data={p.byHour.map((h) => ({
                  label: `${String(h.hour).padStart(2, '0')}:00`,
                  // Hours still to come have no figure, not a zero.
                  values: [h.hour <= hour ? h.today : null, h.lastWeek],
                }))}
              />
            </div>
          </Section>
        </div>
        <div>
          {p.attention.length > 0 && (
            <Section title="Waiting for a person">
              <Table cols={['What']} count={p.attention.length} empty="">
                {p.attention.map((a) => (
                  <tr key={a.title}>
                    <td>
                      {may(a.section) ? (
                        <Link className="font-semibold hover:underline" href={SECTIONS[a.section].path}>
                          {a.title}
                        </Link>
                      ) : (
                        <span className="font-semibold">{a.title}</span>
                      )}
                      <p className="text-[13px] text-muted">{a.detail}</p>
                    </td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
          <Section title="Happening now">
            {feed.events.length ? (
              <ol className="card divide-y divide-line py-1">
                {feed.events.map((e, i) => (
                  <li key={i} className="flex gap-3 py-2">
                    <span className="w-12 shrink-0 text-xs text-muted">{ago(e.at)}</span>
                    <div className="min-w-0 text-[13px]">
                      <Record kind={e.kind} id={e.id}>
                        {e.text}
                      </Record>
                      <p className="truncate text-muted">{e.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="card text-muted">Nothing in the last day.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

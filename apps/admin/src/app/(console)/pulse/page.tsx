import { adminFeed, adminPulse, MOST_PINS, type PulseMetric } from '@kiosk/validation';
import { here } from '@kiosk/shared-types';
import { localTime } from '@kiosk/utilities';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, change, ksh, SECTIONS, weekday, whole } from '@/lib/format';
import { Act } from '@/ui/act';
import { Compare } from '@/ui/compare';
import { Chip, Head, Section, Stat, Table } from '@/ui/parts';
import { Record } from '@/ui/record';
import { Refresh } from '@/ui/refresh';

const GROUPS: [string, string[]][] = [
  ['Orders', ['orders', 'completed', 'open', 'cancelled', 'failed']],
  ['Money', ['gmv', 'revenue', 'margin', 'unpaid']],
  ['People', ['customers', 'businesses', 'riders', 'joined', 'applied']],
  ['Waiting for staff', ['shops_waiting', 'riders_waiting', 'tickets']],
];

const figure = (m: PulseMetric, n: number) => (m.money ? ksh(Math.round(n)) : whole(Math.round(n * 10) / 10));
const odd = (m: PulseMetric) => m.usual !== null && (m.now < m.usual.from || m.now > m.usual.to);
const usually = (m: PulseMetric) =>
  m.usual && `${figure(m, m.money ? m.usual.from : Math.max(0, m.usual.from))} to ${figure(m, m.usual.to)}`;

function Against({ m, was }: { m: PulseMetric; was: number | null }) {
  if (was === null) return <td className="num text-muted">–</td>;
  const c = change(m.now, was);
  const better = m.good === 'neither' || m.now === was ? null : m.now > was === (m.good === 'up');
  return (
    <td className="num">
      {figure(m, was)}
      <span
        className={`block text-xs font-semibold ${better === null || !c ? 'text-muted' : better ? 'text-green-dark' : 'text-red-dark'}`}
      >
        {m.now === was ? 'same' : (c ?? 'from 0')}
      </span>
    </td>
  );
}

export const metadata: Metadata = { title: 'Against other days' };

export default async function Pulse() {
  const [me, p, feed] = await Promise.all([
    whoAmI(),
    load('/overview', adminPulse),
    load('/feed', adminFeed),
  ]);
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  const hour = localTime(new Date(p.at)).getUTCHours();
  const pinned = p.pins.flatMap((k) => p.metrics.find((m) => m.key === k) ?? []);
  const settled = p.metrics.filter((m) => m.closed !== null);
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
      <Head
        title={`${here().name} today, against other days`}
        note={`${weekday(new Date(p.at))}, on the clock there (UTC${p.utcOffset >= 0 ? '+' : ''}${p.utcOffset}). Updates every 30 seconds.`}
      >
        <Act
          action="me.pins"
          label={pinned.length ? 'Change my figures' : 'Keep figures at the top'}
          title="Which figures do you want at the top?"
          note={`Up to ${MOST_PINS}. Only you see this.`}
          fields={[
            {
              name: 'keys',
              label: 'Figures',
              type: 'many',
              options: p.metrics.map((m) => [m.key, m.label]),
              value: pinned.map((m) => m.key),
            },
          ]}
        />
      </Head>
      {pinned.length > 0 && (
        <section
          aria-label="Your figures"
          className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
        >
          {pinned.map((m) => (
            <Stat
              key={m.key}
              label={m.label}
              value={figure(m, m.now)}
              {...(m.usual && {
                note: `${odd(m) ? 'Unusual: normally' : 'Normally'} ${usually(m)}`,
                tone: odd(m) ? ('orange' as const) : ('grey' as const),
              })}
            />
          ))}
        </section>
      )}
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
                    className={`mt-0.5 shrink-0 ${a.level === 'critical' ? 'text-red-dark' : 'text-orange-text'}`}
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
                              {figure(m, m.now)}
                              {odd(m) && (
                                <span className="block text-xs font-semibold text-orange-text">
                                  {`Unusual: normally ${usually(m)}`}
                                </span>
                              )}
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
              <summary className="link text-[13px]">How each figure is counted, and what is unusual</summary>
              <p className="mt-2 text-[13px] text-muted">
                A figure is unusual when it is far outside the last four weeks at this time of day. It needs
                two weeks of orders first. It says where to look, not that something is wrong.
              </p>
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
          <Section
            title="Yesterday and this week"
            note="Yesterday is finished, so it won’t change. This week is Monday until now, against the same days and hours last week."
          >
            <Table
              cols={[
                '',
                '#All of yesterday',
                '#This week',
                '#Last week, same days',
                '#Difference',
                '#Change',
              ]}
              count={settled.length}
              empty=""
            >
              {settled.map((m) => (
                <tr key={m.key}>
                  <th scope="row" className="bg-white text-[13px] font-semibold text-ink">
                    {m.label}
                  </th>
                  <td className="num">{figure(m, m.closed!)}</td>
                  <td className="num font-semibold">{figure(m, m.week!)}</td>
                  <td className="num">{figure(m, m.weekBefore!)}</td>
                  <td className="num">
                    {m.week! > m.weekBefore! ? '+' : ''}
                    {figure(m, m.week! - m.weekBefore!).replace('-', '−')}
                  </td>
                  <td className="num text-muted">{change(m.week!, m.weekBefore!) ?? '–'}</td>
                </tr>
              ))}
            </Table>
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

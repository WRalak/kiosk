import { here } from '@kiosk/shared-types';
import { adminDashboard } from '@kiosk/validation';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, shortDay, weekday, when } from '@/lib/format';
import { Arrange } from '@/ui/arrange';
import { Blocks } from '@/ui/blocks';
import { Compare } from '@/ui/compare';
import { Switcher } from '@/ui/now';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';
import { Widgets } from '@/ui/widgets';

const PERIODS = [1, 7, 30, 90];
const TASK = { support: '/support/', disputes: '/disputes/', case: '/safety/' };

/** The dashboard of whoever is signed in. The API decides which one that is and what is on it. */
export default async function Dashboard({ searchParams }: PageProps<'/'>) {
  const asked = Number((await searchParams).days);
  const [me, d] = await Promise.all([
    whoAmI(),
    load(`/dashboard${PERIODS.includes(asked) ? `?days=${asked}` : ''}`, adminDashboard),
  ]);
  const at = new Date(d.at);
  return (
    <>
      <Head title={d.title} note={`${d.note}. ${here().name}, ${weekday(at)}`}>
        <Updates />
        <Switcher me={me} at="/" />
        <Arrange groups={d.groups} hidden={d.hidden} />
      </Head>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Period" className="flex gap-2">
          {PERIODS.map((n) => (
            <Link
              key={n}
              href={`/?days=${n}`}
              prefetch={false}
              aria-current={n === d.days ? 'true' : undefined}
              className="btn btn-small aria-[current]:border-navy aria-[current]:bg-navy-tint"
            >
              {n === 1 ? 'Today' : `${n} days`}
            </Link>
          ))}
        </nav>
        <p className="text-xs text-muted">
          Signed in as {me.roleName}. Updated <time dateTime={d.at}>{when(d.at)}</time>
        </p>
      </div>
      <Widgets groups={d.groups} days={d.days} />
      {!d.groups.length && (
        <p className="card mb-5 text-muted">
          {d.hidden.length
            ? 'You’ve hidden every figure. Choose Arrange to bring some back.'
            : 'Your role has no figures on this dashboard yet. A super admin can add parts to it.'}
        </p>
      )}
      <div className="grid grid-flow-row-dense items-start gap-5 xl:grid-cols-2">
        <Blocks blocks={d.blocks} me={me} days={d.days} />
        {d.charts.map((c) => (
          <section key={c.key} className="card min-w-0">
            <h2 className="text-base">{c.label}</h2>
            <p className="mb-3 text-[13px] text-muted">Last {c.points.length} days, today included</p>
            {c.points.some((p) => p.values.some(Boolean)) ? (
              <Compare
                label="Day"
                names={c.names}
                money={c.money}
                data={c.points.map((p) => ({ label: shortDay(p.day), values: p.values }))}
              />
            ) : (
              <p className="py-8 text-center text-muted">Nothing in this period yet.</p>
            )}
          </section>
        ))}
        <section className="card min-w-0">
          <h2 className="text-base">Assigned to you</h2>
          {d.tasks.length ? (
            <ul className="mt-1 divide-y divide-line">
              {d.tasks.map((t) => (
                <li key={t.id} className="flex justify-between gap-3 py-2">
                  <Link className="link line-clamp-1" href={`${TASK[t.kind]}${t.id}`}>
                    {t.title}
                  </Link>
                  <span className="shrink-0 text-xs text-muted">{ago(t.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">No ticket or case is yours right now.</p>
          )}
        </section>
        <section className="card min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base">Waiting for your approval</h2>
            <Link className="link shrink-0 text-[13px]" href="/requests" prefetch={false}>
              All approvals
            </Link>
          </div>
          {d.approvals.length ? (
            <ul className="mt-1 divide-y divide-line">
              {d.approvals.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 py-2">
                  <span>
                    {a.title}
                    <span className="block text-xs text-muted">Asked by {a.by}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{ago(a.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">Nothing you could decide is waiting.</p>
          )}
        </section>
        <section className="card min-w-0 xl:col-span-2">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base">
              {d.activity.everyone ? 'Latest staff activity' : 'What you did last'}
            </h2>
            {d.activity.everyone && (
              <Link className="link shrink-0 text-[13px]" href="/audit" prefetch={false}>
                Audit log
              </Link>
            )}
          </div>
          {d.activity.rows.length ? (
            <ul className="mt-1 divide-y divide-line text-[13px]">
              {d.activity.rows.map((a, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-x-3 py-2">
                  <span className="min-w-0">
                    {d.activity.everyone && <strong className="font-semibold">{a.by}: </strong>}
                    {a.action} <span className="text-muted">{a.target}</span>
                  </span>
                  <time dateTime={a.at} className="text-xs text-muted">
                    {when(a.at)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">Nothing yet.</p>
          )}
        </section>
      </div>
    </>
  );
}

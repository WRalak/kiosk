import type { AdminSection } from '@kiosk/shared-types';
import type { AdminNow, AdminProblem, AdminUser } from '@kiosk/validation';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ago, count, ksh, recordPath, SECTIONS, whole, type Tone } from '@/lib/format';
import { Chip } from './parts';

/** The three main dashboards. */
const VIEWS: { path: string; label: string; section: AdminSection }[] = [
  { path: '/', label: 'Executive overview', section: 'overview' },
  { path: '/live', label: 'Live operations', section: 'orders' },
  { path: '/finance/overview', label: 'Financial control', section: 'finance' },
];
export function Switcher({ me, at }: { me: AdminUser; at: string }) {
  const views = VIEWS.filter((v) => me.sections.includes(v.section));
  if (views.length < 2) return null;
  return (
    <nav aria-label="Dashboards" className="flex rounded-xl border border-line bg-white p-1">
      {views.map((v) => (
        <Link
          key={v.path}
          href={v.path}
          prefetch={false}
          aria-current={v.path === at ? 'page' : undefined}
          className="rounded-lg px-3 py-1.5 text-[13px] font-semibold hover:bg-chip aria-[current]:bg-navy aria-[current]:text-white"
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

type Key = keyof AdminNow['figures'];
const FIGURES: Record<Key, { label: string; note: string; path: string; opens: AdminSection; money?: true }> =
  {
    ordersToday: {
      label: 'Orders today',
      note: 'Placed since midnight',
      path: '/orders?view=today',
      opens: 'orders',
    },
    activeDeliveries: {
      label: 'Active deliveries',
      note: 'Trips a rider has taken',
      path: '/live/deliveries',
      opens: 'orders',
    },
    pendingOrders: {
      label: 'Pending orders',
      note: 'Waiting for the shop',
      path: '/orders?view=pending',
      opens: 'orders',
    },
    ridersOnline: {
      label: 'Active riders',
      note: 'Online now',
      path: '/riders?view=working',
      opens: 'riders',
    },
    ridersAvailable: {
      label: 'Available riders',
      note: 'Online with no job',
      path: '/riders?view=online',
      opens: 'riders',
    },
    businessesOpen: {
      label: 'Active businesses',
      note: 'Open right now',
      path: '/businesses?view=open',
      opens: 'businesses',
    },
    customersActive: {
      label: 'Customers online',
      note: 'Used the app in the last 30 min',
      path: '/customers?view=active',
      opens: 'customers',
    },
    gmvToday: {
      label: 'GMV today',
      note: 'Goods ordered, not cancelled',
      path: '/orders?view=today',
      opens: 'orders',
      money: true,
    },
    revenueToday: {
      label: 'Platform revenue',
      note: 'What KIOSK earned today',
      path: '/finance/overview',
      opens: 'finance',
      money: true,
    },
    failedPayments: {
      label: 'Failed payments',
      note: 'Today',
      path: '/transactions?view=failed_today',
      opens: 'transactions',
    },
  };
export const LIVE_FIGURES: Key[] = [
  'activeDeliveries',
  'pendingOrders',
  'ridersOnline',
  'ridersAvailable',
  'failedPayments',
];
/** Each opens the records it counts, for whoever may see them. */
export function Figures({
  me,
  figures,
  only,
}: {
  me: AdminUser;
  figures: AdminNow['figures'];
  only?: Key[];
}) {
  const keys = (only ?? (Object.keys(FIGURES) as Key[])).filter((k) => figures[k] !== null);
  if (!keys.length) return null;
  return (
    <section aria-label="Figures" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {keys.map((k) => {
        const { label, note, path, opens, money } = FIGURES[k];
        const bad = k === 'failedPayments' && figures[k]! > 0;
        const inside = (
          <>
            <span className="block text-[13px] text-muted">{label}</span>
            <span
              className={`mt-0.5 block font-head text-2xl font-extrabold tabular-nums ${bad ? 'text-red' : ''}`}
            >
              {money ? ksh(figures[k]!) : whole(figures[k]!)}
            </span>
            <span className="block text-xs text-muted">{note}</span>
          </>
        );
        return me.sections.includes(opens) ? (
          <Link key={k} href={path} prefetch={false} className="card block px-4 py-3 hover:border-navy">
            {inside}
          </Link>
        ) : (
          <div key={k} className="card px-4 py-3">
            {inside}
          </div>
        );
      })}
    </section>
  );
}

const Problem = ({ p }: { p: AdminProblem }) => {
  const critical = p.level === 'critical';
  const Icon = critical ? CircleAlert : TriangleAlert;
  const path = p.subject ? recordPath(p.subject.kind, p.subject.id) : SECTIONS[p.section].path;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon
        size={18}
        aria-hidden
        className={`mt-0.5 shrink-0 ${critical ? 'text-red' : 'text-orange-text'}`}
      />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {critical && <span className="text-red">Critical: </span>}
          {p.title}
        </p>
        <p className="text-[13px] text-muted">{p.detail}</p>
      </div>
      <div className="shrink-0 text-right text-[13px]">
        {path && (
          <Link className="link" href={path} prefetch={false}>
            {p.subject
              ? p.subject.kind === 'order'
                ? `#${p.subject.label}`
                : p.subject.label
              : `Open ${SECTIONS[p.section].label.toLowerCase()}`}
          </Link>
        )}
        <span className="block text-xs text-muted">{ago(p.since)}</span>
      </div>
    </li>
  );
};
/** What needs a person, worst first. `most` shows the start and links to the rest. */
export function Problems({ problems, most }: { problems: AdminProblem[]; most?: number }) {
  if (!problems.length)
    return (
      <p className="card mb-5 flex items-center gap-3">
        <Chip tone="green">All clear</Chip>
        <span className="text-muted">Nothing KIOSK watches needs a person right now.</span>
      </p>
    );
  const critical = problems.filter((p) => p.level === 'critical').length;
  const shown = problems.slice(0, most);
  return (
    <section aria-label="Problems" className={`card mb-5 py-3 ${critical ? 'border-red' : 'border-orange'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>
          {count(problems.length, 'thing needs', 'things need')} a person
          {critical > 0 && <span className="text-red">{`, ${whole(critical)} critical`}</span>}
        </h2>
        {most && problems.length > most && (
          <Link className="link text-[13px]" href="/alerts">
            See all
          </Link>
        )}
      </div>
      <ul
        className={
          most ? 'grid gap-x-8 divide-y divide-line lg:grid-cols-2 lg:divide-y-0' : 'divide-y divide-line'
        }
      >
        {shown.map((p) => (
          <Problem key={p.key} p={p} />
        ))}
      </ul>
    </section>
  );
}

/** Short lists of figures that open somewhere. */
export const Lines = ({
  title,
  note,
  rows,
  open,
}: {
  title: string;
  note?: string;
  rows: [string, ReactNode, string?][];
  open?: [string, string] | false;
}) => (
  <section className="card">
    <div className="flex items-start justify-between gap-2">
      <h2>{title}</h2>
      {open && (
        <Link className="link shrink-0 text-[13px]" href={open[0]} prefetch={false}>
          {open[1]}
        </Link>
      )}
    </div>
    {note && <p className="text-[13px] text-muted">{note}</p>}
    <dl className="mt-1 divide-y divide-line">
      {rows.map(([name, value, path]) => (
        <div key={name} className="flex justify-between gap-4 py-2">
          <dt className="text-muted">
            {path ? (
              <Link className="hover:underline" href={path} prefetch={false}>
                {name}
              </Link>
            ) : (
              name
            )}
          </dt>
          <dd className="text-right font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  </section>
);

export const DAYS = [7, 30, 90];
/** The period chosen in the address, or 30 days. */
export const daysOf = (value: unknown) => (DAYS.includes(Number(value)) ? Number(value) : 30);
export const Days = ({ path, days }: { path: string; days: number }) => (
  <nav aria-label="Period" className="flex gap-2">
    {DAYS.map((d) => (
      <Link
        key={d}
        href={`${path}?days=${d}`}
        prefetch={false}
        aria-current={d === days ? 'true' : undefined}
        className="btn btn-small aria-[current]:border-navy aria-[current]:bg-navy-tint"
      >
        {d} days
      </Link>
    ))}
  </nav>
);

export const HEALTH = {
  ok: ['Working', 'green'],
  warning: ['Look at it', 'orange'],
  down: ['Not working', 'red'],
  off: ['Not measured', 'grey'],
} satisfies Record<string, [string, Tone]>;

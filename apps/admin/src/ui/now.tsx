import type { AdminSection } from '@kiosk/shared-types';
import type { adminHealth, AdminNow, AdminProblem, AdminUser } from '@kiosk/validation';
import {
  Banknote,
  Bike,
  CircleAlert,
  CircleCheck,
  Clock,
  CreditCard,
  Layers,
  ShoppingBag,
  Store,
  TriangleAlert,
  Truck,
  UserCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { ago, count, ksh, recordPath, SECTIONS, whole, type Tone } from '@/lib/format';
import { Chip } from './parts';

/** The three main dashboards. */
const VIEWS: { path: string; label: string; section: AdminSection }[] = [
  { path: '/', label: 'Platform overview', section: 'overview' },
  { path: '/live', label: 'Live operations', section: 'orders' },
  { path: '/finance/overview', label: 'Financial control', section: 'finance' },
];
export function Switcher({ me, at }: { me: AdminUser; at: string }) {
  // Everyone else has one dashboard of their own, and a menu for the rest.
  if (me.dashboard !== 'platform') return null;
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
const FIGURES: Record<
  Key,
  {
    icon: LucideIcon;
    color: string;
    label: string;
    note: string;
    path: string;
    opens: AdminSection;
    money?: true;
  }
> = {
  ordersToday: {
    icon: ShoppingBag,
    color: '#e04e00',
    label: 'Orders today',
    note: 'Placed since midnight',
    path: '/orders?view=today',
    opens: 'orders',
  },
  activeDeliveries: {
    icon: Truck,
    color: '#168a45',
    label: 'Active deliveries',
    note: 'Trips a rider has taken',
    path: '/live/deliveries',
    opens: 'orders',
  },
  pendingOrders: {
    icon: Clock,
    color: '#b26a00',
    label: 'Pending orders',
    note: 'Waiting for the shop',
    path: '/orders?view=pending',
    opens: 'orders',
  },
  ridersOnline: {
    icon: Bike,
    color: '#7b2cbf',
    label: 'Active riders',
    note: 'Online now',
    path: '/riders?view=working',
    opens: 'riders',
  },
  ridersAvailable: {
    icon: UserCheck,
    color: '#0f766e',
    label: 'Available riders',
    note: 'Online with no job',
    path: '/riders?view=online',
    opens: 'riders',
  },
  businessesOpen: {
    icon: Store,
    color: '#1971c2',
    label: 'Active businesses',
    note: 'Open right now',
    path: '/businesses?view=open',
    opens: 'businesses',
  },
  customersActive: {
    icon: Users,
    color: '#168a45',
    label: 'Customers online',
    note: 'Used the app in the last 30 min',
    path: '/customers?view=active',
    opens: 'customers',
  },
  gmvToday: {
    icon: Layers,
    color: '#263b80',
    label: 'GMV today',
    note: 'Goods ordered, not cancelled',
    path: '/orders?view=today',
    opens: 'orders',
    money: true,
  },
  revenueToday: {
    icon: Banknote,
    color: '#168a45',
    label: 'Platform revenue',
    note: 'What KIOSK earned today',
    path: '/finance/overview',
    opens: 'finance',
    money: true,
  },
  failedPayments: {
    icon: CreditCard,
    color: '#dc3545',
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
        const { icon: Icon, color, label, note, path, opens, money } = FIGURES[k];
        const bad = k === 'failedPayments' && figures[k]! > 0;
        const inside = (
          <>
            <span
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center rounded-xl"
              style={{ color, backgroundColor: `${color}1a` }}
            >
              <Icon size={24} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">{label}</span>
              <span
                className={`mt-0.5 block font-head text-xl font-extrabold tabular-nums ${bad ? 'text-red-dark' : ''}`}
              >
                {money ? ksh(figures[k]!) : whole(figures[k]!)}
              </span>
              <span className="block text-xs text-muted">{note}</span>
            </span>
          </>
        );
        return me.sections.includes(opens) ? (
          <Link
            key={k}
            href={path}
            prefetch={false}
            className="card flex items-start gap-3 px-3.5 py-3 hover:border-navy"
          >
            {inside}
          </Link>
        ) : (
          <div key={k} className="card flex items-start gap-3 px-3.5 py-3">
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
        className={`mt-0.5 shrink-0 ${critical ? 'text-red-dark' : 'text-orange-text'}`}
      />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {critical && <span className="text-red-dark">Critical: </span>}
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
export function Problems({
  problems,
  most,
  narrow = false,
}: {
  problems: AdminProblem[];
  most?: number;
  /** One column, for beside a map. The space around it is the page's. */
  narrow?: boolean;
}) {
  const gap = narrow ? '' : 'mb-5';
  if (!problems.length)
    return (
      <p className={`card flex items-center gap-3 ${gap} ${narrow ? 'flex-wrap' : ''}`}>
        <Chip tone="green">All clear</Chip>
        <span className="text-muted">Nothing in the parts you can open needs a person right now.</span>
      </p>
    );
  const critical = problems.filter((p) => p.level === 'critical').length;
  const shown = problems.slice(0, most);
  return (
    <section
      aria-label="Problems"
      className={`card py-3 ${gap} ${critical ? 'border-red bg-[#fdf1f2]' : 'border-orange bg-[#fff8ee]'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>
          {count(problems.length, 'thing needs', 'things need')} a person
          {critical > 0 && <span className="text-red-dark">{`, ${whole(critical)} critical`}</span>}
        </h2>
        {most && problems.length > most && (
          <Link className="link text-[13px]" href="/alerts">
            See all
          </Link>
        )}
      </div>
      <ul
        className={
          most && !narrow
            ? 'grid gap-x-8 divide-y divide-line lg:grid-cols-2 lg:divide-y-0'
            : 'divide-y divide-line'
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
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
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
    {children}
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

type Health = z.output<typeof adminHealth>['board'];
/** What isn't working, by name. What isn't measured is said to be so, and is never counted as working. */
export function HealthCard({ board, path }: { board: Health; path: string }) {
  const bad = board.filter((b) => b.state === 'down' || b.state === 'warning');
  const working = board.filter((b) => b.state === 'ok').length;
  const unknown = board.filter((b) => b.state === 'off');
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-2">
        <h2>Platform health</h2>
        <Link className="link shrink-0 text-[13px]" href={path} prefetch={false}>
          Details
        </Link>
      </div>
      {bad.length ? (
        <ul className="mt-2 divide-y divide-line">
          {bad.map((b) => (
            <li key={b.name} className="flex items-start justify-between gap-3 py-2">
              <span>
                <span className="font-semibold">{b.name}</span>
                <span className="block text-xs text-muted">{b.detail}</span>
              </span>
              <Chip tone={HEALTH[b.state][1]}>{HEALTH[b.state][0]}</Chip>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 flex items-center gap-3">
          <CircleCheck size={40} aria-hidden className="shrink-0 text-green" />
          <p className="font-semibold">Everything measured is working</p>
        </div>
      )}
      <p className="mt-3 text-[13px] text-muted">
        {whole(working)} of {whole(board.length)} parts working.
        {unknown.length > 0 && ` Not measured: ${unknown.map((b) => b.name).join(', ')}.`}
      </p>
    </section>
  );
}

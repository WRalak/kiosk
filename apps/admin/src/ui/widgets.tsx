import type { AdminDashboard } from '@kiosk/validation';
import type { WidgetKey } from '@kiosk/shared-types';
import {
  Banknote,
  Bike,
  Clock,
  CreditCard,
  HeartPulse,
  Landmark,
  LifeBuoy,
  MapPin,
  Percent,
  Scale,
  ShoppingBag,
  Store,
  Tag,
  Ticket,
  TrendingUp,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { CATEGORY_KEYS } from '@kiosk/shared-types';
import { categoryLabel, ksh, minutes, whole } from '@/lib/format';

type Widget = AdminDashboard['groups'][number]['widgets'][number];
/** The first that fits. One colour for each kind of record, so a finger finds it again. */
const LOOK: [RegExp, LucideIcon, string][] = [
  [/_growth$/, TrendingUp, '#263b80'],
  [/_rate$|_on_time$|_kept$/, Percent, '#0f766e'],
  [/^orders_(pending|preparing|awaiting)/, Clock, '#b26a00'],
  [/^orders/, ShoppingBag, '#e04e00'],
  [/^deliveries/, Truck, '#168a45'],
  [/^riders_(cash|paid)/, Banknote, '#0f766e'],
  [/^riders/, Bike, '#7b2cbf'],
  [/^businesses/, Store, '#1971c2'],
  [/^customers/, Users, '#168a45'],
  [/^(tickets)/, LifeBuoy, '#1971c2'],
  [/^disputes/, Scale, '#b26a00'],
  [/^(coupon|referrals)/, Ticket, '#7b2cbf'],
  [/^promo/, Tag, '#e04e00'],
  [/^payments/, CreditCard, '#dc3545'],
  [/^(merchant|rider)_|_pending$|^settled/, Landmark, '#263b80'],
  [/^place/, MapPin, '#1971c2'],
  [/^category/, Store, '#7b2cbf'],
  [/^health/, HeartPulse, '#dc3545'],
];
const lookOf = (key: WidgetKey) =>
  LOOK.find(([fits]) => fits.test(key)) ?? ([/./, Banknote, '#168a45'] as const);

/** Says what is missing instead of showing a nought nobody counted. */
export function shown({ kind, value, key }: Pick<Widget, 'kind' | 'value' | 'key'>): string {
  if (value === null) return kind === 'change' ? 'Nothing to compare' : 'Nothing yet';
  if (typeof value === 'string')
    return key === 'category_top' && (CATEGORY_KEYS as readonly string[]).includes(value)
      ? categoryLabel(value as (typeof CATEGORY_KEYS)[number])
      : value;
  if (kind === 'money') return ksh(value);
  if (kind === 'percent') return `${value}%`;
  if (kind === 'minutes') return minutes(value);
  if (kind === 'change') return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`;
  return whole(value);
}
const during = (days: number) => (days === 1 ? 'Today' : `Last ${days} days`);

/** As many in a row as leaves no card alone on the last one. */
const wide = (n: number) =>
  n === 6 || n === 3 ? 'xl:grid-cols-3' : [4, 7, 8, 11, 12].includes(n) ? 'xl:grid-cols-4' : 'xl:grid-cols-5';

export const Widgets = ({ groups, days }: { groups: AdminDashboard['groups']; days: number }) =>
  groups.map((g) => (
    <section key={g.title} aria-label={g.title} className="mb-5">
      <h2 className="mb-2 text-base">{g.title}</h2>
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${wide(g.widgets.length)}`}>
        {g.widgets.map((w) => {
          const [, Icon, color] = lookOf(w.key);
          const bad = w.alert && typeof w.value === 'number' && w.value > 0;
          const text = shown(w);
          const inside = (
            <>
              <span
                aria-hidden
                className="hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex"
                style={{ color, backgroundColor: `${color}1a` }}
              >
                <Icon size={21} />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium">{w.label}</span>
                <span
                  className={`mt-0.5 block font-head font-extrabold tabular-nums ${w.value === null ? 'text-sm text-muted' : 'text-xl'} ${bad ? 'text-red-dark' : ''}`}
                >
                  {text}
                </span>
                <span className="block text-xs text-muted">
                  {w.period && `${during(days)}. `}
                  {w.note}
                </span>
              </span>
            </>
          );
          return w.path ? (
            <Link
              key={w.key}
              href={w.path}
              prefetch={false}
              className="card flex items-start gap-3 px-3.5 py-3 hover:border-navy"
            >
              {inside}
            </Link>
          ) : (
            <div key={w.key} className="card flex items-start gap-3 px-3.5 py-3">
              {inside}
            </div>
          );
        })}
      </div>
    </section>
  ));

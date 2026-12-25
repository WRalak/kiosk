import { ORDER_STATUSES, PAYMENT_LABELS, PAYMENT_METHODS } from '@kiosk/shared-types';
import { reportFilters, type ReportFilters } from '@kiosk/validation';
import { fromLocal } from '@kiosk/utilities';
import { mainCategories, isoDay, ORDER, search } from './format';

const DAY = 86_400_000;
const FIELDS = [
  'category',
  'businessId',
  'riderId',
  'customerId',
  'estate',
  'paymentMethod',
  'status',
] as const;
export interface Chosen {
  from: string;
  to: string;
  filters: ReportFilters;
  /** Ready to put after `?` for the API. */
  query: string;
  /** The last filters were wrong and have been left out. */
  invalid: boolean;
}

/** Dates in the address are days there, both included. The API takes exact times. */
export function readFilters(params: Record<string, string | string[] | undefined>, now = new Date()): Chosen {
  const day = (key: string) => {
    const v = params[key];
    return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
  };
  const to = day('to') ?? isoDay(now);
  const from = day('from') ?? isoDay(new Date(Date.parse(to) - 29 * DAY));
  const range = {
    from: fromLocal(from).toISOString(),
    to: new Date(fromLocal(to).getTime() + DAY).toISOString(),
  };
  const picked = Object.fromEntries(
    FIELDS.flatMap((f) => (typeof params[f] === 'string' && params[f] ? [[f, params[f]]] : [])),
  );
  const parsed = reportFilters.safeParse({ ...range, ...picked });
  const filters = parsed.success ? parsed.data : range;
  return { from, to, filters, query: search(filters).slice(1), invalid: !parsed.success || from > to };
}
export const choices = (estates: string[]): [(typeof FIELDS)[number], string, [string, string][]][] => [
  ['category', 'Category', mainCategories().map((c) => [c.key, c.label])],
  ['estate', 'Estate', estates.map((e) => [e, e])],
  ['paymentMethod', 'Payment', PAYMENT_METHODS.map((m) => [m, PAYMENT_LABELS[m]])],
  ['status', 'Order status', ORDER_STATUSES.map((s) => [s, ORDER[s][0]])],
];

import { sql } from 'drizzle-orm';
import { addUp, localDay } from '../database/model';
import * as t from '../models';
import { aheadBy, localTime } from '@kiosk/utilities';
import type { BusinessStatement, PayoutView } from '@kiosk/validation';
import { LedgerEntry, type LedgerAccount, type PayoutDoc } from '../models/finance';

const HOUR = 3_600_000;
export const REAL = { simulated: { $ne: true } };

/** Midnight where the business is, `days` ago. */
export function dayStart(daysAgo = 0, now = new Date()): Date {
  const local = localTime(now);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - daysAgo * 24 * HOUR - aheadBy());
}
export const periodStart = (period: 'today' | 'week' | 'month') =>
  dayStart({ today: 0, week: 6, month: 29 }[period]);

interface Sum {
  type: string;
  debit: LedgerAccount;
  credit: LedgerAccount;
  amount: number;
  count: number;
  discount: number;
  delivery: number;
}

/** A business's money for a period, straight from the ledger, so it always matches what is paid. */
export async function businessStatement(
  businessId: string,
  from: Date,
  to = new Date(),
): Promise<BusinessStatement> {
  const meta = (key: string) => addUp(sql`(${t.ledgerEntries.meta} ->> ${key})::bigint`);
  const sums = await LedgerEntry.totals<Sum>(
    {
      type: sql`${t.ledgerEntries.type}`,
      debit: sql`${t.ledgerEntries.debit}`,
      credit: sql`${t.ledgerEntries.credit}`,
      amount: addUp(t.ledgerEntries.amount),
      count: sql`count(*)`,
      discount: meta('businessDiscount'),
      delivery: meta('ownDelivery'),
    },
    { businessId, ...REAL, at: { $gt: from, $lte: to } },
    sql`group by 1, 2, 3`,
  );
  const pick = (type: string, side: 'debit' | 'credit', account: LedgerAccount = 'business_payable') =>
    sums.filter((s) => s.type === type && s[side] === account).reduce((n, s) => n + s.amount, 0);
  const sales = sums.find((s) => s.type === 'sale');
  const commissionReturned = pick('refund', 'debit', 'commission_revenue');
  const commissionable = (sales?.amount ?? 0) - (sales?.delivery ?? 0);
  const statement = {
    orders: sales?.count ?? 0,
    productSales: commissionable + (sales?.discount ?? 0),
    discounts: sales?.discount ?? 0,
    commissionable,
    commission: pick('commission', 'debit'),
    deliveryKept: sales?.delivery ?? 0,
    refunds: pick('refund', 'debit') + commissionReturned,
    commissionReturned,
    cashKept: pick('customer_payment', 'debit'),
    charges:
      pick('ad_payment', 'debit') + pick('subscription_payment', 'debit') - pick('ad_payment', 'credit'),
    corrections: pick('correction', 'credit') - pick('correction', 'debit'),
  };
  return {
    ...statement,
    // A campaign paid for earlier and stopped now can leave more coming back than going out.
    charges: Math.max(0, statement.charges),
    corrections: statement.corrections + Math.max(0, -statement.charges),
    net:
      statement.commissionable -
      statement.commission +
      statement.deliveryKept -
      statement.refunds +
      statement.commissionReturned -
      statement.cashKept -
      statement.charges +
      statement.corrections,
  };
}

/** One bar a day, oldest first, with empty days included. */
export async function daily(match: object, days: number, amount = addUp(t.ledgerEntries.amount)) {
  const start = dayStart(days - 1);
  const rows = await LedgerEntry.totals<{ id: string; amount: number }>(
    { id: localDay(t.ledgerEntries.at), amount },
    { ...match, ...REAL, at: { $gte: start } },
    sql`group by 1`,
  );
  const found = new Map(rows.map((r) => [r.id, r.amount]));
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(start.getTime() + i * 24 * HOUR + aheadBy()).toISOString().slice(0, 10);
    return { day, amount: found.get(day) ?? 0 };
  });
}

export async function sumOf(match: object): Promise<number> {
  const [row] = await LedgerEntry.totals({ amount: addUp(t.ledgerEntries.amount) }, { ...match, ...REAL });
  return Number(row!.amount);
}

export const toPayout = (p: PayoutDoc): PayoutView => ({
  id: String(p.id),
  gross: p.gross,
  deductions: p.deductions,
  net: p.net,
  status: p.status,
  destination:
    p.channel === 'b2c' ? p.destination : `${p.channel === 'till' ? 'Till' : 'Paybill'} ${p.destination}`,
  reference: p.mpesaRef ?? null,
  periodFrom: p.periodFrom?.toISOString() ?? null,
  periodTo: p.periodTo.toISOString(),
  paidAt: p.paidAt?.toISOString() ?? null,
});

type Cell = string | number | null | undefined;
/** Text that a spreadsheet would run as a formula is defused. */
const cell = (value: Cell) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export const toCsv = (rows: Cell[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

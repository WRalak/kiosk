import { adminFinanceNow, type AdminFinanceNow } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { ago, ksh, whole } from '@/lib/format';
import { Lines, Switcher } from '@/ui/now';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Financial control' };
type Amounts = AdminFinanceNow['gmv'];
const add = (list: Amounts[]): Amounts => ({
  today: list.reduce((n, a) => n + a.today, 0),
  week: list.reduce((n, a) => n + a.week, 0),
  month: list.reduce((n, a) => n + a.month, 0),
});

export default async function FinancialControl() {
  const [me, f] = await Promise.all([whoAmI(), load('/boards/finance', adminFinanceNow)]);
  const may = (s: (typeof me.sections)[number], path: string) => (me.sections.includes(s) ? path : undefined);
  const line = (
    label: string,
    a: Amounts,
    how: { minus?: true; bold?: true; note?: string; plain?: true } = {},
  ) => (
    <tr key={label} className={how.bold ? 'bg-surface font-bold' : undefined}>
      <th scope="row" className="bg-transparent text-[13px] font-[inherit] text-ink">
        {label}
        {how.note && <span className="block text-xs font-normal text-muted">{how.note}</span>}
      </th>
      {(['today', 'week', 'month'] as const).map((k) => (
        <td key={k} className="num">
          {how.plain ? whole(a[k]) : ksh(how.minus ? -a[k] : a[k])}
        </td>
      ))}
    </tr>
  );
  const COLS = ['', '#Today', '#This week', '#This month'];
  const { own, checks: c } = f;
  const check = (n: number) => <Chip tone={n ? 'orange' : 'green'}>{n ? whole(n) : 'None'}</Chip>;
  return (
    <>
      <Head
        title="Financial control"
        note="From the ledger. Weeks start on Monday and months on the 1st. Test money is left out."
      >
        <Updates />
        <Switcher me={me} at="/finance/overview" />
      </Head>
      {(!c.balanced || c.ledgerProblems > 0) && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red-dark">
          {c.balanced
            ? `The hourly check found ${whole(c.ledgerProblems)} problem${c.ledgerProblems === 1 ? '' : 's'} in the ledger. Look before sending payouts.`
            : 'The ledger doesn’t balance. Stop payouts and ask engineering to look before anything else is sent.'}
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <Section
            title="Sales"
            note="What customers bought. Most of this belongs to the shops, not to KIOSK."
          >
            <Table cols={COLS} count={1} empty="">
              {line('GMV, delivered orders', f.gmv, { bold: true })}
              {line('Delivered orders', f.orders, { plain: true })}
            </Table>
          </Section>
          <Section title="KIOSK’s own money" note="Only this is platform revenue.">
            <Table cols={COLS} count={1} empty="">
              {line('Platform commission', own.commission)}
              {line('Customer service fees', own.serviceFees)}
              {line('Advertising and subscriptions', own.otherIncome)}
              {line('Delivery fees collected', own.deliveryFees)}
              {line('Rider compensation', own.riderPay, { minus: true })}
              {line('Delivery margin', own.deliveryMargin, {
                note: 'Fees less rider pay, counted once below',
              })}
              {line('Payment processing', own.processing, { minus: true })}
              {line('Promotions, rewards and refunds KIOSK paid', own.givenAway, { minus: true })}
              {line('Net platform revenue', own.netRevenue, { bold: true })}
              {line('Operating costs', own.expenses, {
                minus: true,
                note: 'Only the ones staff have recorded',
              })}
              {line('Net operating result', own.result, { bold: true })}
            </Table>
          </Section>
          <Section title="Collected from customers" note="Where their payments arrived.">
            <Table cols={COLS} count={1} empty="">
              {f.collected.map((x) =>
                line(
                  x.label,
                  x.amounts,
                  x.key === 'cash' ? { note: 'Taken by riders or shops at the door' } : {},
                ),
              )}
              {line('Total', add(f.collected.map((x) => x.amounts)), { bold: true })}
            </Table>
          </Section>
          <Section title="Sent out" note="Confirmed by the provider.">
            <Table cols={COLS} count={1} empty="">
              {line('Merchant settlements', f.sent.businesses)}
              {line('Rider payouts', f.sent.riders)}
              {line('Refunds to customers', f.sent.refunds)}
              {line('Total', add(Object.values(f.sent)), { bold: true })}
            </Table>
          </Section>
        </div>
        <div className="space-y-5">
          <Lines
            title="Owed to others now"
            note="KIOSK holds this money, but it isn’t KIOSK’s."
            rows={[
              ['Businesses', ksh(f.owed.businesses), may('payouts', '/payouts?view=business')],
              ['Riders', ksh(f.owed.riders), may('payouts', '/payouts?view=rider')],
              ['Payouts on their way', ksh(f.owed.onTheWay), may('payouts', '/payouts?view=sending')],
              ['Refunds approved, not sent', ksh(f.owed.refunds), may('refunds', '/refunds?view=approved')],
              ['Customers’ KIOSK credit', ksh(f.owed.credit)],
              [
                'Payments without an order',
                ksh(f.owed.unmatched),
                may('transactions', '/transactions?view=unmatched'),
              ],
            ]}
          />
          <Lines
            title="Where the money is"
            note="By the ledger. Compare it with each statement."
            rows={
              f.held.length
                ? f.held.map((h) => [h.label, ksh(h.amount), `/finance/ledger?account=${h.key}`])
                : [['Nothing yet', ksh(0)]]
            }
          />
          <Lines
            title="Reconciliation"
            note={
              c.checkedAt
                ? `Checked every hour, last ${ago(c.checkedAt)} ago`
                : 'The hourly check hasn’t run yet'
            }
            rows={[
              [
                'Debits equal credits',
                <Chip key="b" tone={c.balanced ? 'green' : 'red'}>
                  {c.balanced ? 'Yes' : 'No'}
                </Chip>,
                '/finance/ledger',
              ],
              [
                'Problems the check found',
                c.checkedAt ? check(c.ledgerProblems) : <Chip key="p">Not checked yet</Chip>,
              ],
              [
                'Payments without an answer',
                check(c.paymentsWaiting),
                may('transactions', '/transactions?view=pending'),
              ],
              [
                'Payments without an order',
                check(c.unmatched),
                may('transactions', '/transactions?view=unmatched'),
              ],
              ['Refunds to decide', check(c.refundsToDecide), may('refunds', '/refunds?view=requested')],
              ['Payouts to approve', check(c.payoutsToApprove), may('payouts', '/payouts?view=waiting')],
              [
                'Payouts failed or unconfirmed',
                check(c.payoutsFailed),
                may('payouts', '/payouts?view=attention'),
              ],
            ]}
          />
        </div>
      </div>
    </>
  );
}

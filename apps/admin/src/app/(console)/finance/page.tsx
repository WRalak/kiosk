import { hasPower } from '@kiosk/shared-types';
import { adminFinance, EXPENSE_CATEGORIES, type Profitability } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { pickCountry } from '@/lib/country';
import { readFilters } from '@/lib/filters';
import { change, isoDay, ksh, period, share, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Bars } from '@/ui/bars';
import { FilterForm } from '@/ui/filter-form';
import { Chip, Export, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Finance' };
const PLACES: [string, string][] = [
  ['bank', 'Bank'],
  ['mpesa', 'M-Pesa'],
  ['owner_funds', 'Owner’s money'],
];

export default async function Finance({ searchParams }: PageProps<'/finance'>) {
  // Days start and end on that country’s clock.
  await pickCountry();
  const chosen = readFilters(await searchParams);
  const [d, me] = await Promise.all([load(`/finance?${chosen.query}`, adminFinance), whoAmI()]);
  const [s, was] = [d.summary, d.previous];
  const versus = (key: keyof Profitability & ('gmv' | 'grossRevenue' | 'netRevenue' | 'operatingProfit')) => {
    const c = change(s[key], was[key]);
    return {
      note: c ? `${c} on the period before` : 'No earlier figure',
      tone: !c ? ('grey' as const) : s[key] >= was[key] ? ('green' as const) : ('orange' as const),
    };
  };
  const line = (label: string, amount: number, kind: 'in' | 'out' | 'total' = 'in', note?: string) => (
    <tr key={label} className={kind === 'total' ? 'bg-surface font-bold' : undefined}>
      <td>
        {label}
        {note && <span className="block text-xs font-normal text-muted">{note}</span>}
      </td>
      <td className="num">{ksh(kind === 'out' ? -amount : amount)}</td>
    </tr>
  );
  const filtered = Object.keys(chosen.filters).length > 2;
  return (
    <>
      <Head title="Finance" note="KIOSK’s revenue, costs and what it owes, from the ledger">
        <Link className="btn btn-small" href="/finance/ledger">
          Ledger
        </Link>
        <Export report="revenue_daily" query={chosen.query} label="Daily CSV" />
        <Export report="revenue_daily" query={chosen.query} format="xlsx" label="Daily Excel" />
      </Head>
      <FilterForm path="/finance" chosen={chosen} />
      {!d.balanced && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red">
          The ledger doesn’t balance. Stop payouts and ask engineering to look before anything else is sent.
        </p>
      )}
      <Stats>
        <Stat label="GMV" value={ksh(s.gmv)} {...versus('gmv')} />
        <Stat label="Gross platform revenue" value={ksh(s.grossRevenue)} {...versus('grossRevenue')} />
        <Stat label="Net platform revenue" value={ksh(s.netRevenue)} {...versus('netRevenue')} />
        <Stat
          label="Operating profit (estimate)"
          value={ksh(s.operatingProfit)}
          {...versus('operatingProfit')}
        />
        <Stat label="Completed orders" value={whole(s.completedOrders)} />
        <Stat
          label="Delivery margin"
          value={ksh(s.deliveryMargin)}
          note={s.deliveryMargin < 0 ? 'Riders cost more than customers pay' : 'After rider pay'}
          tone={s.deliveryMargin < 0 ? 'red' : 'green'}
        />
        <Stat label="Owed to businesses" value={ksh(d.owedToBusinesses)} note="Now" />
        <Stat label="Owed to riders" value={ksh(d.owedToRiders)} note="Now" />
      </Stats>
      <div className="mb-7 grid items-start gap-5 lg:grid-cols-2">
        <section>
          <h2 className="mb-3">How the profit is worked out</h2>
          <Table cols={['Line', '#Amount']} count={1} empty="">
            {line('Commission', s.commission, 'in', `${share(s.commission, s.gmv)} of GMV`)}
            {line('Delivery fees', s.deliveryFees, 'in', 'Paid by customers for KIOSK riders')}
            {line('Rider pay', s.riderPayments, 'out')}
            {line(
              'Delivery margin',
              s.deliveryMargin,
              'total',
              'Only this part of delivery counts as revenue',
            )}
            {line(
              'Loss KIOSK chose to cover',
              s.deliverySubsidies,
              'in',
              'Moved to promotional delivery subsidies below, so it doesn’t distort ordinary revenue',
            )}
            {line('Service fees', s.serviceFees)}
            {line('Advertising', s.advertising)}
            {line('Subscriptions', s.subscriptions)}
            {line('Gross platform revenue', s.grossRevenue, 'total')}
            {line('Promotional delivery subsidies', s.deliverySubsidies, 'out')}
            {line('Payment processing', s.processing, 'out')}
            {line('KIOSK promotions', s.promotions, 'out')}
            {line('Referral rewards', s.referrals, 'out')}
            {line('Loyalty rewards', s.loyalty, 'out')}
            {line('Refunds KIOSK paid for', s.refundLosses, 'out')}
            {line('Net platform revenue', s.netRevenue, 'total')}
            {s.expenses.map((e) => line(words(e.category), e.amount, 'out'))}
            {line(
              'Operating profit (estimate)',
              s.operatingProfit,
              'total',
              'Before tax, and only as complete as the expenses recorded',
            )}
          </Table>
          {filtered && (
            <p className="mt-2 text-[13px] text-muted">
              With filters on, costs that belong to no single order (rider trips, payout charges, running
              costs) are left out.
            </p>
          )}
        </section>
        <div>
          <Section title="Net platform revenue over time">
            <div className="card">
              <Bars
                name="net platform revenue"
                money
                data={d.weeks.map((w) => ({ label: period(w.label), value: w.net }))}
              />
            </div>
          </Section>
          <Section title="Where the money is now">
            <div className="card">
              <Facts
                rows={[
                  ['Payouts on their way', ksh(d.payoutsOnTheirWay)],
                  ['Refunds waiting to go out', ksh(d.refundsWaiting)],
                  ['KIOSK credit customers hold', ksh(d.customerCredit)],
                  ['Cash riders are holding', ksh(d.cashWithRiders)],
                  ['Refunded in this period', ksh(s.refunds)],
                  [
                    `Delivery subsidy this ${d.subsidy.period}`,
                    d.subsidy.on ? `${ksh(d.subsidy.used)} of ${ksh(d.subsidy.budget)}` : 'Off',
                  ],
                ]}
              />
            </div>
          </Section>
          {hasPower(me.role, 'ledger') && (
            <Section title="Record money" note="Costs and transfers outside KIOSK’s own payments.">
              <div className="flex flex-wrap gap-2">
                <Act
                  action="expense.add"
                  label="Record an expense"
                  kind="navy"
                  once
                  title="Record an expense"
                  fields={[
                    {
                      name: 'category',
                      label: 'Kind',
                      type: 'select',
                      options: EXPENSE_CATEGORIES.map((c) => [
                        c,
                        c === 'sms' ? 'SMS and sign-in codes' : words(c),
                      ]),
                    },
                    { name: 'amount', label: 'Amount (KSh)', type: 'number' },
                    { name: 'paidOn', label: 'Paid on', type: 'date', value: isoDay() },
                    { name: 'paidFrom', label: 'Paid from', type: 'select', options: PLACES },
                    { name: 'reference', label: 'Reference', max: 120, note: 'Invoice or receipt number' },
                  ]}
                  done="Expense recorded"
                />
                <Act
                  action="transfer.add"
                  label="Record a transfer"
                  once
                  title="Record a transfer"
                  note="For money you’ve already moved. This only records it."
                  fields={[
                    { name: 'from', label: 'From', type: 'select', options: PLACES },
                    { name: 'to', label: 'To', type: 'select', options: PLACES, value: 'mpesa' },
                    { name: 'amount', label: 'Amount (KSh)', type: 'number' },
                    { name: 'reference', label: 'Reference', max: 120 },
                  ]}
                  done="Transfer recorded"
                />
              </div>
            </Section>
          )}
        </div>
      </div>
      <Section title="By period">
        <Table
          cols={[
            'Period',
            '#Orders',
            '#GMV',
            '#Commission',
            '#Delivery margin',
            '#Service fees',
            '#Refunded',
            '#Net revenue',
          ]}
          count={d.weeks.length}
          empty="No periods."
        >
          {d.weeks.map((w) => (
            <tr key={w.label}>
              <td className="font-semibold whitespace-nowrap">{period(w.label)}</td>
              <td className="num">{whole(w.orders)}</td>
              <td className="num">{ksh(w.gmv)}</td>
              <td className="num">{ksh(w.commission)}</td>
              <td className="num">{ksh(w.deliveryMargin)}</td>
              <td className="num">{ksh(w.serviceFees)}</td>
              <td className="num">{ksh(w.refunds)}</td>
              <td className="num font-bold">{ksh(w.net)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Account balances"
        action={
          <Chip tone={d.balanced ? 'green' : 'red'}>
            {d.balanced ? 'Ledger balances' : 'Doesn’t balance'}
          </Chip>
        }
      >
        <Table cols={['Account', 'Kind', '#Balance']} count={d.accounts.length} empty="No entries yet.">
          {d.accounts.map((a) => (
            <tr key={a.account}>
              <td>
                <Link className="font-semibold hover:underline" href={`/finance/ledger?account=${a.account}`}>
                  {words(a.account)}
                </Link>
              </td>
              <td>{words(a.kind)}</td>
              <td className="num">{ksh(a.balance)}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

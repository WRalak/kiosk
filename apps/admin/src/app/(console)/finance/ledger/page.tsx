import { hasPower } from '@kiosk/shared-types';
import { adminLedger } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ksh, listQuery, search, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Export, Head, Pager, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Ledger' };
const TYPES =
  'customer_payment sale commission delivery_fee service_fee promotion credit_used rider_earning delivery_subsidy refund payout cash_handed_in referral_reward loyalty_reward ad_payment subscription_payment processing_fee operating_expense transfer correction'.split(
    ' ',
  );
const ACCOUNTS =
  'mpesa bank rider_cash customer_deposits unmatched_receipts business_payable rider_payable payouts_in_transit refunds_payable customer_credit ads_prepaid order_clearing owner_funds commission_revenue delivery_revenue service_fee_revenue ad_revenue subscription_revenue rider_cost delivery_subsidy_cost promotion_cost referral_cost loyalty_cost refund_loss payment_cost operating_expense'.split(
    ' ',
  );
const REVERSIBLE = [
  'commission',
  'rider_earning',
  'operating_expense',
  'transfer',
  'processing_fee',
  'subscription_payment',
];

export default async function Ledger({ searchParams }: PageProps<'/finance/ledger'>) {
  const params = await searchParams;
  const { q, page } = listQuery(params);
  const pick = (v: unknown, from: string[]) => (from.includes(String(v)) ? String(v) : 'all');
  const query = { q, page, type: pick(params.type, TYPES), account: pick(params.account, ACCOUNTS) };
  const [data, me] = await Promise.all([load(`/ledger${search(query)}`, adminLedger), whoAmI()]);
  const select = (name: 'type' | 'account', label: string, options: string[]) => (
    <div>
      <label className="label" htmlFor={name}>
        {label}
      </label>
      <select id={name} name={name} className="field" defaultValue={query[name]}>
        <option value="all">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {words(o)}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <Head
        title="Ledger"
        note="Every movement of money, twice: once out of an account and once into another. Nothing is ever edited or deleted."
      >
        <Link className="btn btn-small" href="/finance">
          Back to finance
        </Link>
        <Export report="ledger" />
        <Export report="ledger" format="xlsx" label="Excel" />
      </Head>
      <form action="/finance/ledger" key={search(query)} className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="q">
            Reference
          </label>
          <input id="q" name="q" className="field" defaultValue={q} maxLength={80} />
        </div>
        {select('type', 'What happened', TYPES)}
        {select('account', 'Account', ACCOUNTS)}
        <button className="btn btn-navy">Show</button>
      </form>
      <Table
        cols={['When', 'What', 'Into (debit)', 'Out of (credit)', '#Amount', 'Reference', 'By', '']}
        count={data.rows.length}
        empty="No entries match."
      >
        {data.rows.map((e) => (
          <tr key={e.id}>
            <td className="whitespace-nowrap">{when(e.at)}</td>
            <td>
              <span className="font-semibold">{words(e.type)}</span>
              {e.simulated && (
                <div className="mt-1">
                  <Chip>Test money</Chip>
                </div>
              )}
            </td>
            <td>{words(e.debit)}</td>
            <td>{words(e.credit)}</td>
            <td className="num font-semibold">{ksh(e.amount)}</td>
            <td>
              {e.orderId ? (
                <Link className="link" href={`/orders/${e.orderId}`}>
                  {e.reference}
                </Link>
              ) : (
                e.reference
              )}
            </td>
            <td className="max-w-44 truncate" title={e.actor}>
              {e.actor}
            </td>
            <td className="text-right">
              {e.reversed ? (
                <Chip>Reversed</Chip>
              ) : (
                hasPower(me.role, 'ledger') &&
                REVERSIBLE.includes(e.type) && (
                  <Act
                    action="ledger.reverse"
                    id={e.id}
                    label="Reverse"
                    kind="red"
                    title={`Reverse ${ksh(e.amount)}?`}
                    note="Adds an opposite entry. The original stays in the ledger."
                    fields={[{ name: 'reason', label: 'Reason', type: 'textarea', max: 300 }]}
                    done="Reversed"
                  />
                )
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/finance/ledger" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

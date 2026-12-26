import { adminRefunds } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { count, ksh, listQuery, search, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Export, Filters, Head, Pager, Stat, Stats, Table } from '@/ui/parts';
import type { ComponentProps } from 'react';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Refunds' };
const KIND = {
  complaint: 'Customer asked',
  cancelled: 'Order cancelled',
  overpayment: 'Paid too much',
  left_out: 'Not in stock',
};

export default async function Refunds({ searchParams }: PageProps<'/refunds'>) {
  const query = listQuery(await searchParams);
  const d = await load(`/refunds${search(query)}`, adminRefunds);
  return (
    <>
      <Head
        title="Refunds"
        note="Approved refunds go back to the customer’s M-Pesa and are deducted from the business payout."
      >
        <Export report="refunds" />
      </Head>
      <Stats>
        <Stat
          label="Waiting for a decision"
          value={ksh(d.waiting.amount)}
          note={count(d.waiting.count, 'refund')}
          tone={d.waiting.count ? 'orange' : 'green'}
        />
      </Stats>
      <Filters
        path="/refunds"
        query={query}
        placeholder="Order number"
        views={[
          ['all', 'All'],
          ['requested', 'Waiting'],
          ['approved', 'Approved'],
          ['paid', 'Paid'],
          ['declined', 'Declined'],
        ]}
      />
      <Table
        cols={['Customer', 'Order', '#Amount', 'Reason', 'Business says', 'Status', '']}
        count={d.rows.length}
        empty="No refunds match."
      >
        {d.rows.map((r) => (
          <tr key={r.id}>
            <td className="font-bold">{r.customer}</td>
            <td>
              <Link className="link" href={`/orders/${r.orderId}`}>
                #{r.order}
              </Link>
              <div className="text-xs text-muted">{r.business}</div>
            </td>
            <td className="num">
              <span className="font-semibold">{ksh(r.amount)}</span>
            </td>
            <td className="max-w-64">
              {r.reason}
              {r.byStaff && <span className="block text-xs text-muted">Recommended by staff</span>}
              <div className="text-xs text-muted">{`${KIND[r.kind]} · ${when(r.at)}`}</div>
            </td>
            <td>
              {r.businessView ? (
                <Chip tone={r.businessView === 'agrees' ? 'green' : 'orange'}>{words(r.businessView)}</Chip>
              ) : (
                'No answer yet'
              )}
            </td>
            <td>
              <Chip tone={tone(r.status)}>{words(r.status)}</Chip>
              {r.borneBy && (
                <div className="mt-1 text-xs text-muted">{`Paid for by ${r.borneBy === 'kiosk' ? 'KIOSK' : 'the business'}`}</div>
              )}
            </td>
            <td>
              {r.status === 'requested' && d.canDecide && (
                <div className="flex justify-end gap-2">
                  <Act
                    action="refund.decide"
                    id={r.id}
                    label="Approve"
                    kind="green"
                    fixed={{ decision: 'approve' }}
                    title={`Refund ${r.customer}`}
                    note="It goes back to the customer’s M-Pesa now, or waits in Payouts if a second person must approve."
                    // The shop never sent these goods, so how much it is and who pays aren't a choice.
                    {...(r.kind === 'left_out' && { fixed: { decision: 'approve', borneBy: 'business' } })}
                    fields={[
                      ...(r.kind === 'left_out'
                        ? []
                        : ([
                            {
                              name: 'amount',
                              label: 'Amount (KSh)',
                              type: 'number',
                              value: r.amount,
                              note: 'M-Pesa can’t send less than KSh 10.',
                            },
                            {
                              name: 'borneBy',
                              label: 'Who pays for it',
                              type: 'select',
                              options: [
                                ['business', 'The business'],
                                ['kiosk', 'KIOSK'],
                              ],
                              value: r.kind === 'overpayment' ? 'kiosk' : 'business',
                            },
                          ] satisfies ComponentProps<typeof Act>['fields'])),
                      { ...REASON, label: 'Why' },
                    ]}
                    done="Refund approved"
                  />
                  {r.kind === 'complaint' && (
                    <Act
                      action="refund.decide"
                      id={r.id}
                      label="Decline"
                      fixed={{ decision: 'decline' }}
                      title="Decline this refund?"
                      fields={[
                        { name: 'note', label: 'Message to the customer', type: 'textarea', max: 300 },
                      ]}
                      done="Declined"
                    />
                  )}
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {!d.canDecide && (
        <p className="mt-3 text-[13px] text-muted">
          Your role can see refunds. Operations, Finance or a Super Admin decides them.
        </p>
      )}
      <Pager path="/refunds" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

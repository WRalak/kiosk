import { adminTransactions } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh, listQuery, search, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Export, Filters, Head, Pager, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'M-Pesa reconciliation' };

export default async function Transactions({ searchParams }: PageProps<'/transactions'>) {
  const query = listQuery(await searchParams);
  const d = await load(`/transactions${search(query)}`, adminTransactions);
  const n = (c: { count: number }) => `${c.count} ${c.count === 1 ? 'payment' : 'payments'}`;
  return (
    <>
      <Head
        title="M-Pesa reconciliation"
        note="Every Daraja payment against its order. KIOSK only marks an order paid after Safaricom confirms it."
      >
        <Export report="mpesa" label="Statement CSV" />
        <Export report="mpesa" format="xlsx" label="Excel" />
      </Head>
      <Stats>
        <Stat
          label="Confirmed today"
          value={ksh(d.confirmedToday.amount)}
          note={n(d.confirmedToday)}
          tone="green"
        />
        <Stat
          label="Pending"
          value={ksh(d.pending.amount)}
          note={n(d.pending)}
          tone={d.pending.count ? 'orange' : 'grey'}
        />
        <Stat
          label="Unmatched"
          value={ksh(d.unmatched.amount)}
          note={n(d.unmatched)}
          tone={d.unmatched.count ? 'red' : 'grey'}
        />
        <Stat label="Failed today" value={ksh(d.failedToday.amount)} note={n(d.failedToday)} />
      </Stats>
      <Filters
        path="/transactions"
        query={query}
        placeholder="Receipt, phone or order"
        views={[
          ['all', 'All'],
          ['mpesa', 'M-Pesa'],
          ['airtel', 'Airtel Money'],
          ['card', 'Cards'],
          ['unmatched', 'Unmatched'],
          ['pending', 'Pending'],
          ['confirmed', 'Confirmed'],
          ['failed_today', 'Failed today'],
          ['failed', 'Failed'],
        ]}
      />
      <Table
        cols={['Receipt', 'Payer', '#Amount', 'For', 'Time', 'Status', '']}
        count={d.rows.length}
        empty="No payments match."
      >
        {d.rows.map((t) => (
          <tr key={t.id}>
            <td className="font-bold">{t.receipt ?? '–'}</td>
            <td>{t.payer}</td>
            <td className="num font-semibold">{ksh(t.amount)}</td>
            <td>{t.order ? `#${t.order}` : t.purpose === 'rider_cash' ? 'Rider cash' : 'No order'}</td>
            <td className="whitespace-nowrap">{when(t.at)}</td>
            <td>
              <Chip tone={tone(t.status)}>{words(t.status)}</Chip>
              {t.simulated && (
                <div className="mt-1">
                  <Chip>Simulated</Chip>
                </div>
              )}
            </td>
            <td>
              <div className="flex justify-end gap-2">
                {t.status === 'pending' && (
                  <Act action="payment.check" id={t.id} label="Ask Safaricom" done="Checked with Safaricom" />
                )}
                {t.status === 'unmatched' && (
                  <>
                    <Act
                      action="payment.match"
                      id={t.id}
                      label="Match"
                      kind="navy"
                      title={`Which order is ${ksh(t.amount)} for?`}
                      fields={[{ name: 'order', label: 'Order number', max: 20, note: 'For example K-1042' }]}
                      done="Matched"
                    />
                    <Act
                      action="payment.return"
                      id={t.id}
                      label="Send back"
                      title={`Send ${ksh(t.amount)} back?`}
                      note="It goes to the phone that paid, now, or waits in Payouts if a second person must approve."
                      fields={[{ name: 'reason', label: 'Reason', max: 300 }]}
                      done="Sent back"
                    />
                  </>
                )}
              </div>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/transactions" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

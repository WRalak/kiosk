import { adminLicences } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { date, listQuery, search, tone, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Pager, Table } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Licences' };

export default async function Licences({ searchParams }: PageProps<'/licences'>) {
  const query = listQuery(await searchParams, 'pending');
  const [data, me] = await Promise.all([load(`/licences${search(query)}`, adminLicences), whoAmI()]);
  const mayDecide = me.powers.includes('licences');
  return (
    <>
      <Head
        title="Licences"
        note="Licences to sell alcohol and other goods with a minimum age. Nothing is sold until one is approved here."
      >
        <Link className="btn btn-small" href="/restricted">
          What is being sold
        </Link>
      </Head>
      <Filters
        path="/licences"
        query={query}
        views={[
          ['pending', 'To check'],
          ['approved', 'Approved'],
          ['soon', 'Running out in 30 days'],
          ['expired', 'Run out'],
          ['rejected', 'Turned down'],
          ['withdrawn', 'Withdrawn'],
          ['every', 'All'],
        ]}
        placeholder="Business or licence number"
      />
      <Table
        cols={['Business', 'Licence', 'Runs out', 'Status', 'Checked', '']}
        count={data.rows.length}
        empty="No licences here."
      >
        {data.rows.map((l) => (
          <tr key={l.id}>
            <td>
              <Link className="link font-bold" href={`/businesses/${l.businessId}`} prefetch={false}>
                {l.business}
              </Link>
              <div className="text-xs text-muted">Sent {date(l.sentAt)}</div>
            </td>
            <td>
              {l.kind}
              <div className="text-xs text-muted">{`${l.number} · ${l.issuer}`}</div>
            </td>
            <td className="whitespace-nowrap">{date(l.expiresOn)}</td>
            <td>
              <Chip tone={tone(l.status)}>{words(l.status)}</Chip>
            </td>
            <td className="max-w-72">
              {l.note ?? '–'}
              {l.decidedBy && <div className="text-xs text-muted">{l.decidedBy}</div>}
            </td>
            <td>
              {mayDecide && (
                <div className="flex flex-wrap justify-end gap-2">
                  <Act action="licence.open" id={l.id} label="Open file" />
                  {l.status === 'pending' && (
                    <>
                      <Act
                        action="licence.decide"
                        id={l.id}
                        label="Approve"
                        kind="green"
                        fixed={{ decision: 'approve' }}
                        title={`Approve the licence of ${l.business}?`}
                        note="Read the file and check it with whoever issued it first. KIOSK has no link to any licensing register, so this rests on your check."
                        fields={[
                          {
                            name: 'expiresOn',
                            label: 'Runs out on, as printed on it',
                            type: 'date',
                            value: l.expiresOn,
                          },
                          {
                            name: 'checkedWith',
                            label: 'How you checked it with the issuer',
                            type: 'textarea',
                            max: 300,
                            note: 'Who you spoke to or where you looked, with any reference. Kept for good.',
                          },
                        ]}
                        done="Approved"
                      />
                      <Act
                        action="licence.decide"
                        id={l.id}
                        label="Turn down"
                        kind="red"
                        fixed={{ decision: 'reject' }}
                        title="Turn this licence down?"
                        fields={[{ ...REASON, note: 'The business sees this.' }]}
                        done="Turned down"
                      />
                    </>
                  )}
                  {l.status === 'approved' && (
                    <Act
                      action="licence.withdraw"
                      id={l.id}
                      label="Withdraw"
                      kind="red"
                      title={`Stop accepting this licence of ${l.business}?`}
                      note="It can’t sell these goods from this moment. A shop that is only for them is paused. Orders already accepted go ahead."
                      fields={[{ ...REASON, note: 'The business sees this.' }]}
                      done="Withdrawn"
                    />
                  )}
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/licences" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

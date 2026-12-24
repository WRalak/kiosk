import { hasPower } from '@kiosk/shared-types';
import { adminPayouts } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { count, date, ksh, listQuery, search, tone, when, words } from '@/lib/format';
import { Act, PickPayouts } from '@/ui/act';
import { Chip, Export, Filters, Head, Pager, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Payouts' };
const STATUS = {
  waiting: 'Waiting for approval',
  sending: 'With M-Pesa',
  unknown: 'No answer',
  failed: 'Failed',
  paid: 'Paid',
  cancelled: 'Cancelled',
};

export default async function Payouts({ searchParams }: PageProps<'/payouts'>) {
  const query = listQuery(await searchParams);
  const [d, me] = await Promise.all([load(`/payouts${search(query)}`, adminPayouts), whoAmI()]);
  const may = hasPower(me.role, 'payouts');
  const sendable = d.rows.filter((p) => p.status === 'waiting');
  const reason = { name: 'reason', label: 'Reason', type: 'textarea', max: 300 } as const;
  return (
    <>
      <Head
        title="Payouts"
        note="Prepared on schedule, sent only when a person approves, and marked paid only when Safaricom confirms."
      >
        <Export report="settlements" />
        <Export report="rider_earnings" label="Rider earnings" />
        {may && (
          <>
            <Act
              action="payouts.prepare"
              label="Prepare businesses"
              fixed={{ payeeType: 'business' }}
              title="Prepare business payouts?"
              note="Works out what each business is owed now. Nothing is sent."
              done="Prepared"
            />
            <Act
              action="payouts.prepare"
              label="Prepare riders"
              fixed={{ payeeType: 'rider' }}
              title="Prepare rider payouts?"
              note="Works out what each rider is owed, less the cash they hold. Nothing is sent."
              done="Prepared"
            />
          </>
        )}
      </Head>
      <Stats>
        <Stat
          label="Waiting for approval"
          value={ksh(d.waiting.amount)}
          note={count(d.waiting.count, 'payout')}
          tone={d.waiting.count ? 'yellow' : 'green'}
        />
        <Stat
          label="Need a person"
          value={d.attention}
          note={d.attention ? 'Failed or no answer' : 'All clear'}
          tone={d.attention ? 'red' : 'green'}
        />
        <Stat label="On hold" value={d.holds.length} />
      </Stats>
      <Filters
        path="/payouts"
        query={query}
        placeholder="Name or receipt"
        views={[
          ['all', 'All'],
          ['waiting', 'Waiting'],
          ['attention', 'Needs a person'],
          ['sending', 'With M-Pesa'],
          ['paid', 'Paid'],
          ['business', 'Businesses'],
          ['rider', 'Riders'],
          ['customer', 'Refunds'],
        ]}
      />
      {may && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <PickPayouts rows={sendable.map((p) => ({ id: p.id, net: p.net }))} />
        </div>
      )}
      <Table
        cols={['', 'To', '#Earned', '#Taken off', '#To send', 'Period', 'Status', 'By', '']}
        count={d.rows.length}
        empty="No payouts match."
      >
        {d.rows.map((p) => (
          <tr key={p.id}>
            <td>
              {may && p.status === 'waiting' && (
                <input
                  type="checkbox"
                  data-payout={p.id}
                  aria-label={`Choose the payout to ${p.payee}`}
                  className="size-4.5 accent-navy"
                />
              )}
            </td>
            <td>
              <span className="font-bold">{p.payee}</span>
              <div className="text-xs text-muted">{`${p.payeeType === 'customer' ? 'Refund' : words(p.payeeType)} · ${p.destination}`}</div>
            </td>
            <td className="num">{ksh(p.gross)}</td>
            <td className="num">{ksh(-p.deductions)}</td>
            <td className="num font-bold">{ksh(p.net)}</td>
            <td className="whitespace-nowrap">
              {p.periodFrom ? `${date(p.periodFrom)} – ${date(p.periodTo)}` : date(p.periodTo)}
            </td>
            <td className="max-w-56">
              <Chip tone={tone(p.status)}>{STATUS[p.status]}</Chip>
              {p.simulated && (
                <div className="mt-1">
                  <Chip>Simulated</Chip>
                </div>
              )}
              {p.failure && <div className="mt-1 text-xs text-red">{p.failure}</div>}
              {p.reference && (
                <div className="mt-1 text-xs text-muted">{`${p.reference}${p.paidAt ? ` · ${when(p.paidAt)}` : ''}`}</div>
              )}
            </td>
            <td className="text-xs">
              {`Prepared by ${p.preparedBy}`}
              {p.approvedBy && <div>{`Approved by ${p.approvedBy}`}</div>}
              {p.attempts > 1 && <div>{`${p.attempts} tries`}</div>}
            </td>
            <td>
              {may && (
                <div className="flex justify-end gap-2">
                  {p.status === 'failed' && (
                    <Act
                      action="payouts.approve"
                      label="Try again"
                      kind="green"
                      fixed={{ ids: [p.id] }}
                      title={`Send ${ksh(p.net)} again?`}
                      note={`To ${p.payee}, ${p.destination}. Safaricom said the last try failed, so this can’t pay twice.`}
                      yes="Send now"
                    />
                  )}
                  {(p.status === 'failed' || p.status === 'waiting') && (
                    <Act
                      action="payouts.cancel"
                      id={p.id}
                      label="Cancel"
                      title="Cancel this payout?"
                      note="The money stays owed and goes into the next batch."
                      fields={[reason]}
                      done="Cancelled"
                    />
                  )}
                  {p.status === 'unknown' && (
                    <Act
                      action="payouts.resolve"
                      id={p.id}
                      label="Say what happened"
                      kind="navy"
                      title="What does the M-Pesa statement say?"
                      note="Safaricom never answered. Find this payout on the statement before you choose, because a wrong answer here can pay someone twice."
                      fields={[
                        {
                          name: 'outcome',
                          label: 'Outcome',
                          type: 'select',
                          options: [
                            ['paid', 'It was sent'],
                            ['failed', 'It never went'],
                          ],
                        },
                        {
                          name: 'receipt',
                          label: 'M-Pesa receipt',
                          max: 14,
                          when: { name: 'outcome', is: ['paid'] },
                        },
                        { ...reason, label: 'How you checked', when: { name: 'outcome', is: ['failed'] } },
                      ]}
                    />
                  )}
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/payouts" query={query} total={d.total} pageSize={d.pageSize} />
      <div className="mt-7">
        <Section
          title="On hold"
          note="No payout is prepared for these until the hold is lifted."
          action={
            may && (
              <div className="flex gap-2">
                {(['business', 'rider'] as const).map((kind) => (
                  <Act
                    key={kind}
                    action="payouts.hold"
                    label={`Hold a ${kind}`}
                    fixed={{ payeeType: kind, hold: true }}
                    title={`Hold payouts to a ${kind}`}
                    fields={[
                      {
                        name: 'payeeId',
                        label: kind === 'business' ? 'Business' : 'Rider',
                        type: 'lookup',
                        kind,
                      },
                      reason,
                    ]}
                    kind="red"
                  />
                ))}
              </div>
            )
          }
        >
          <Table cols={['Name', 'Kind', '']} count={d.holds.length} empty="Nobody is on hold.">
            {d.holds.map((h) => (
              <tr key={h.payeeId}>
                <td className="font-semibold">{h.name}</td>
                <td>{words(h.payeeType)}</td>
                <td className="text-right">
                  {may && (
                    <Act
                      action="payouts.hold"
                      label="Lift hold"
                      kind="green"
                      fixed={{ payeeType: h.payeeType, payeeId: h.payeeId, hold: false }}
                      title={`Pay ${h.name} again?`}
                      fields={[reason]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

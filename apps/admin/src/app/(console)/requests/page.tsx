import { APPROVALS } from '@kiosk/shared-types';
import { adminRequests } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh, listQuery, search, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Pager } from '@/ui/parts';
import { Record, REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Pending approvals' };

export default async function Requests({ searchParams }: PageProps<'/requests'>) {
  const query = listQuery(await searchParams, 'waiting');
  const d = await load(`/requests${search(query)}`, adminRequests);
  return (
    <>
      <Head
        title="Pending approvals"
        note="Large or lasting changes need two people. Nobody can approve what they asked for."
      />
      <Filters
        path="/requests"
        query={query}
        searchable={false}
        views={[
          ['waiting', `Waiting (${d.waiting})`],
          ['done', 'Decided'],
          ['every', 'All'],
        ]}
      />
      {!d.rows.length && <p className="card py-8 text-center text-muted">Nothing is waiting.</p>}
      <div className="space-y-3">
        {d.rows.map((r) => (
          <article key={r.id} className="card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-muted">{APPROVALS[r.kind].label}</p>
                <h2>{r.title}</h2>
              </div>
              <div className="flex items-center gap-2">
                {r.amount !== null && <strong className="tabular-nums">{ksh(r.amount)}</strong>}
                <Chip tone={r.cutOff ? 'red' : tone(r.status)}>{r.cutOff ? 'Cut off' : words(r.status)}</Chip>
              </div>
            </div>
            <p className="my-2 whitespace-pre-line">{r.detail}</p>
            <p className="text-[13px]">
              <strong>Why: </strong>
              {r.reason}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              {`Asked for by ${r.askedBy} · ${when(r.askedAt)}`}
              {r.status === 'waiting' && ` · runs out ${when(r.expiresAt)}`}
              {r.decidedBy && ` · decided by ${r.decidedBy}${r.decidedAt ? `, ${when(r.decidedAt)}` : ''}`}
              {r.subject && (
                <>
                  {' · '}
                  <Record kind={r.subject.kind} id={r.subject.id}>
                    See the record
                  </Record>
                </>
              )}
            </p>
            {r.note && <p className="mt-1 text-[13px]">“{r.note}”</p>}
            {r.cutOff && (
              <p className="mt-2 font-semibold text-red-dark">
                Someone agreed, but the work stopped before it finished. Check the record before asking again.
              </p>
            )}
            {r.status === 'waiting' && !r.cutOff && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {r.whyNot ? (
                  <p className="text-[13px] text-muted">{r.whyNot}</p>
                ) : (
                  <>
                    <Act
                      action="request.decide"
                      id={r.id}
                      label="Approve"
                      kind="green"
                      fixed={{ approve: true }}
                      title={`Approve: ${r.title}?`}
                      note="It happens as soon as you approve, with your name next to theirs."
                      fields={[{ ...REASON, name: 'note', label: 'What you checked' }]}
                      done="Approved and done"
                    />
                    <Act
                      action="request.decide"
                      id={r.id}
                      label="Refuse"
                      kind="red"
                      fixed={{ approve: false }}
                      title={`Refuse: ${r.title}?`}
                      fields={[{ ...REASON, name: 'note', label: 'Why not' }]}
                      done="Refused"
                    />
                  </>
                )}
                {r.mine && (
                  <Act
                    action="request.withdraw"
                    id={r.id}
                    label="Withdraw it"
                    title="Withdraw your request?"
                    fields={[REASON]}
                    done="Withdrawn"
                  />
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      <Pager path="/requests" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

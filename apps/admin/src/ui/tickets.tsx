import {
  DISPUTE_CATEGORIES,
  DISPUTE_DECISIONS,
  LIMIT_LABELS,
  PRIORITIES,
  TICKET_TOPICS,
} from '@kiosk/shared-types';
import { adminTicket, adminTickets, disputeEvidence } from '@kiosk/validation';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, ksh, listQuery, minutes, ORDER, PRIORITY, search, when, whole, words } from '@/lib/format';
import { Act } from './act';
import { DisputeActions, Earlier, Evidence } from './evidence';
import { Chip, Facts, Filters, Head, Pager, Section, Stat, Stats, Table } from './parts';
import { History, OpenCase, options, REASON, Record, Reveal } from './record';

type Kind = 'support' | 'disputes';
const STAGE = { open: 'yellow', pending: 'navy', escalated: 'red' } as const;

export async function Tickets({
  section,
  title,
  note,
  params,
}: {
  section: Kind;
  title: string;
  note: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const query = listQuery(params, 'open');
  const d = await load(`/${section}${search(query)}`, adminTickets);
  return (
    <>
      <Head title={title} note={note} />
      <Stats>
        <Stat label="Open" value={whole(d.open)} />
        <Stat label="Resolved today" value={whole(d.resolvedToday)} />
      </Stats>
      <Filters
        path={`/${section}`}
        query={query}
        placeholder="Name, phone or words"
        views={[
          ['open', 'Open'],
          ['mine', 'Mine'],
          ['unassigned', 'Nobody’s yet'],
          ['unanswered', 'No reply yet'],
          ['urgent', 'Urgent and high'],
          ['delivery', 'Delivery'],
          ['business', 'From businesses'],
          ...(section === 'disputes'
            ? ([
                ['rider', 'From riders'],
                ['customer', 'From customers'],
                ['appeals', 'Appeals'],
              ] as [string, string][])
            : []),
          ['pending', 'Waiting for them'],
          ['escalated', 'Escalated'],
          ['resolved', 'Resolved'],
          ['every', 'All'],
        ]}
      />
      <Table
        cols={['From', 'Message', 'Order', 'Priority', 'Handled by', 'Age', 'Status']}
        count={d.rows.length}
        empty="Nothing here."
      >
        {d.rows.map((t) => (
          <tr key={t.id}>
            <td>
              <Link className="font-bold hover:underline" href={`/${section}/${t.id}`}>
                {t.from}
              </Link>
              <div className="text-xs whitespace-nowrap text-muted">{`${words(t.role)} · ${t.phone}`}</div>
            </td>
            <td className="max-w-md">
              <span className="line-clamp-2">{t.message}</span>
              <span className="text-xs text-muted">
                {[
                  t.reference,
                  t.side ? 'Their side of a dispute' : t.kind === 'appeal' && 'Appeal',
                  t.category && DISPUTE_CATEGORIES[t.category].label,
                  t.topic && words(t.topic),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </td>
            <td>
              {t.orderId ? (
                <Link className="link" href={`/orders/${t.orderId}`}>
                  #{t.order}
                </Link>
              ) : (
                '–'
              )}
            </td>
            <td>
              <Chip tone={PRIORITY[t.priority]}>{words(t.priority)}</Chip>
            </td>
            <td>{t.owner ?? <span className="font-semibold text-orange-text">Nobody yet</span>}</td>
            <td className="whitespace-nowrap">{ago(t.at)}</td>
            <td>
              <Chip tone={t.status === 'resolved' ? 'green' : STAGE[t.stage]}>
                {t.status === 'resolved'
                  ? t.decision
                    ? DISPUTE_DECISIONS[t.decision]
                    : 'Resolved'
                  : t.stage === 'pending'
                    ? 'Waiting for them'
                    : words(t.stage)}
              </Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path={`/${section}`} query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

/** Asks for the customer. Whoever may decide refunds does, and it is never the person who asked. */
export const RecommendRefund = ({ orderId }: { orderId: string }) => (
  <Act
    action="refund.recommend"
    id={orderId}
    label="Recommend a refund"
    title="Recommend a refund?"
    note="Nothing is paid now. Someone else, who may approve refunds, decides."
    fields={[{ name: 'amount', label: 'Amount (KSh)', type: 'number' }, REASON]}
    done="Sent for a decision"
  />
);

const DID: Record<string, string> = {
  reply: 'KIOSK replied',
  note: 'Staff note',
  message: 'They wrote',
  evidence: 'They added photos',
  asked: 'Another side was asked',
};
const text = (label: string, note?: string, max = 300) =>
  ({ name: 'text', label, type: 'textarea', max, ...(note && { note }) }) as const;

export async function TicketPage({ section, id }: { section: Kind; id: string }) {
  const [t, me, d] = await Promise.all([
    load(`/${section}/${id}`, adminTicket),
    whoAmI(),
    section === 'disputes' ? load(`/disputes/${id}/evidence`, disputeEvidence) : null,
  ]);
  const action = `ticket.${section}` as const;
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  const open = t.status === 'open';
  const waited = (at: string) => (Date.parse(at) - Date.parse(t.at)) / 60_000;
  return (
    <>
      <Head
        title={`${t.person.name}: ${words(t.kind)}`}
        note={`${d?.reference ? `${d.reference} · ` : ''}Opened ${when(t.at)} · ID ${t.id}`}
      >
        {open && !t.owner && <Act action={action} id={t.id} label="Take it" fixed={{ action: 'take' }} />}
        {open && (
          <>
            <Act
              action={action}
              id={t.id}
              label="Reply"
              kind="navy"
              fixed={{ action: 'reply' }}
              title={`Reply to ${t.person.name}`}
              fields={[text('Message', 'Sent to their phone.', 400)]}
              done="Sent"
            />
            {d ? (
              <DisputeActions id={t.id} name={t.person.name} of={d} me={me} />
            ) : (
              <Act
                action={action}
                id={t.id}
                label="Resolve"
                kind="green"
                fixed={{ action: 'resolve' }}
                title="How was this resolved?"
                fields={[text('Outcome', 'They get this too.')]}
                done="Resolved"
              />
            )}
          </>
        )}
        {!open && !d?.sideOf && (
          <Act
            action={action}
            id={t.id}
            label="Open it again"
            fixed={{ action: 'reopen' }}
            title={d ? 'Open this again?' : 'Open this ticket again?'}
            note={d ? 'The decision is taken off, and stays in the record with your reason.' : undefined}
            fields={[text('Why')]}
          />
        )}
      </Head>
      <div className="mb-5 flex flex-wrap gap-2">
        <Chip tone={open ? STAGE[t.stage] : 'green'}>
          {open ? (t.stage === 'pending' ? 'Waiting for them' : words(t.stage)) : 'Resolved'}
        </Chip>
        <Chip tone={PRIORITY[t.priority]}>{words(t.priority)} priority</Chip>
        {t.topic && <Chip>{words(t.topic)}</Chip>}
        <Chip tone={t.owner ? 'navy' : 'orange'}>{t.owner?.name ?? 'Nobody yet'}</Chip>
        {t.reopened > 0 && <Chip tone="orange">{`Opened again ${t.reopened}×`}</Chip>}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          {d && <Evidence id={t.id} of={d} />}
          <Section title={d ? 'Conversation and staff notes' : 'Conversation'}>
            <ol className="space-y-2">
              <li className="card">
                <p className="text-xs text-muted">{`${t.person.name} · ${when(t.at)}`}</p>
                <p className="mt-1 whitespace-pre-wrap">{t.message}</p>
              </li>
              {t.events.map((e, i) => (
                <li
                  key={i}
                  className={`card ${e.kind === 'reply' ? 'bg-navy-tint' : e.kind === 'note' ? 'border-dashed' : 'py-2'}`}
                >
                  <p className="text-xs text-muted">{`${DID[e.kind] ?? words(e.kind)} · ${e.by} · ${when(e.at)}`}</p>
                  {e.text && <p className="mt-1 whitespace-pre-wrap">{e.text}</p>}
                </li>
              ))}
            </ol>
            {t.outcome && (
              <p className="card mt-2 border-green">
                <strong>Outcome: </strong>
                {t.outcome}
              </p>
            )}
          </Section>
          <div className="flex flex-wrap gap-2">
            <Act
              action={action}
              id={t.id}
              label="Add a staff note"
              fixed={{ action: 'note' }}
              title="Note for staff"
              fields={[text('Note', 'The customer never sees this.', 1000)]}
            />
            {open && (
              <>
                <Act
                  action={action}
                  id={t.id}
                  label="Assign"
                  fixed={{ action: 'assign' }}
                  title="Who handles this?"
                  fields={[
                    {
                      name: 'to',
                      label: 'Person',
                      type: 'select',
                      options: t.staff.map((s) => [s.id, s.name]),
                      value: t.owner?.id ?? t.staff[0]?.id ?? '',
                    },
                  ]}
                />
                <Act
                  action={action}
                  id={t.id}
                  label="Sort"
                  fixed={{ action: 'sort' }}
                  title="Priority and topic"
                  fields={[
                    {
                      name: 'priority',
                      label: 'Priority',
                      type: 'select',
                      options: options(PRIORITIES),
                      value: t.priority,
                    },
                    {
                      name: 'topic',
                      label: 'Topic',
                      type: 'select',
                      options: [['', 'Not sorted'], ...options(TICKET_TOPICS)],
                      value: t.topic ?? '',
                      empty: 'null',
                    },
                  ]}
                />
                {t.stage !== 'pending' && (
                  <Act action={action} id={t.id} label="Waiting for them" fixed={{ action: 'pending' }} />
                )}
                {t.stage !== 'escalated' && (
                  <Act
                    action={action}
                    id={t.id}
                    label="Escalate"
                    kind="red"
                    fixed={{ action: 'escalate' }}
                    title="Escalate this?"
                    note="Managers see it first on their list."
                    fields={[text('What you need from them')]}
                  />
                )}
                {section === 'support' && t.kind === 'support' && (
                  <Act
                    action={action}
                    id={t.id}
                    label="Make it a dispute"
                    fixed={{ action: 'dispute' }}
                    done="Moved to disputes"
                  />
                )}
              </>
            )}
            {open && t.order && <RecommendRefund orderId={t.order.id} />}
            {t.caseId ? (
              <Record kind="case" id={t.caseId}>
                See the case
              </Record>
            ) : (
              <OpenCase
                me={me}
                kind={t.order ? 'order' : 'customer'}
                id={t.order?.id ?? t.person.accountId}
                name={t.order ? `#${t.order.number}` : t.person.name}
                ticketId={t.id}
              />
            )}
          </div>
        </div>
        <div>
          <Section title="Who wrote">
            <div className="card">
              <Facts
                rows={[
                  [
                    'Name',
                    may('customers') ? (
                      <Link key="n" className="link" href={`/customers/${t.person.accountId}`}>
                        {t.person.name}
                      </Link>
                    ) : (
                      t.person.name
                    ),
                  ],
                  ['Wrote as', words(t.person.role)],
                  ['Phone', t.person.phone],
                  ['Joined', t.person.since ? when(t.person.since) : '–'],
                  ['Orders', whole(t.person.orders)],
                  ['Tickets', whole(t.person.tickets)],
                  ...(t.person.limits.length
                    ? [
                        ['Stopped from', t.person.limits.map((l) => LIMIT_LABELS[l]).join(', ')] as [
                          string,
                          string,
                        ],
                      ]
                    : []),
                  ...(t.person.record
                    ? [
                        [
                          'Record',
                          <Record key="r" kind={t.person.record.kind} id={t.person.record.id}>
                            {words(t.person.record.kind)}
                          </Record>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                  [
                    'Signed in on',
                    t.person.devices.length
                      ? t.person.devices.map((d, i) => (
                          <span key={i} className="block">
                            {`${d.device}${d.app ? `, ${d.app} app` : ''}`}
                            <span className="text-muted">{` · ${ago(d.lastUsed)} ago`}</span>
                          </span>
                        ))
                      : 'Nothing right now',
                  ],
                ]}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {may('customers') && t.person.devices.length > 0 && (
                  <Act
                    action="customer.signout"
                    id={t.person.accountId}
                    label="Sign out everywhere"
                    title={`Sign ${t.person.name} out of every phone?`}
                    note="For a lost or shared phone. They sign in again with a code sent to their number."
                    fields={[REASON]}
                    done="Signed out"
                  />
                )}
                <Reveal me={me} kind="customer" id={t.person.accountId} name={t.person.name} />
              </div>
            </div>
          </Section>
          {t.order && (
            <Section title="Order">
              <div className="card">
                <Facts
                  rows={[
                    [
                      'Number',
                      <Record key="o" kind="order" id={t.order.id}>
                        #{t.order.number}
                      </Record>,
                    ],
                    ['Status', ORDER[t.order.status][0]],
                    ['Total', ksh(t.order.total)],
                    ['Payment', words(t.order.payment)],
                    [
                      'Business',
                      may('businesses') ? (
                        <Record key="b" kind="business" id={t.order.business.id}>
                          {t.order.business.name}
                        </Record>
                      ) : (
                        t.order.business.name
                      ),
                    ],
                    ...(t.order.riderId && may('riders')
                      ? [
                          [
                            'Rider',
                            <Record key="r" kind="rider" id={t.order.riderId}>
                              Open their record
                            </Record>,
                          ] as [string, React.ReactNode],
                        ]
                      : []),
                  ]}
                />
              </div>
            </Section>
          )}
          {d && <Earlier of={d} />}
          <Section title="Times">
            <div className="card">
              <Facts
                rows={[
                  ['First reply after', t.firstReplyAt ? minutes(waited(t.firstReplyAt)) : 'Not yet'],
                  ['Resolved after', t.resolvedAt ? minutes(waited(t.resolvedAt)) : 'Not yet'],
                ]}
              />
            </div>
          </Section>
        </div>
      </div>
      <History kind="ticket" id={t.id} />
    </>
  );
}

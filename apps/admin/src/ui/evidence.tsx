import {
  DECIDABLE,
  DISPUTE_CATEGORIES,
  DISPUTE_DECISIONS,
  ORDER_EVENTS,
  type AtFault,
} from '@kiosk/shared-types';
import type { AdminUser, DisputeEvidence } from '@kiosk/validation';
import Link from 'next/link';
import { ksh, ORDER, tone, when, whole, words } from '@/lib/format';
import { Act } from './act';
import { Chip, Facts, Section, Table } from './parts';

type Event = NonNullable<DisputeEvidence['order']>['events'][number];
const distance = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
const whatOf = (e: Event) =>
  e.kind === 'status'
    ? e.value === 'pending'
      ? 'Ordered'
      : (ORDER[e.value as keyof typeof ORDER]?.[0] ?? words(e.value ?? ''))
    : e.kind === 'payment'
      ? `Payment: ${words(e.value ?? '').toLowerCase()}`
      : ORDER_EVENTS[e.kind];
/** Every step of an order, with who made it. The database keeps this list, and nobody can change a line. */
export const Steps = ({ events }: { events: Event[] }) => (
  <Table cols={['When', 'Step', 'By', 'Distance']} count={events.length} empty="Nothing was kept.">
    {events.map((e, i) => (
      <tr key={i}>
        <td className="whitespace-nowrap">{when(e.at)}</td>
        <td className="font-semibold">{whatOf(e)}</td>
        <td>
          {e.by}
          {e.byKind === 'staff' && <div className="text-xs text-muted">KIOSK staff</div>}
        </td>
        <td>
          {e.metres === null
            ? '–'
            : `${distance(e.metres)} from the ${e.kind === 'collected' ? 'shop' : 'address'}`}
        </td>
      </tr>
    ))}
  </Table>
);

const FAULT: Record<AtFault, string> = {
  customer: 'The customer',
  business: 'The business',
  rider: 'The rider',
  kiosk: 'KIOSK',
  nobody: 'Nobody',
};
const sayTo = (max = 600) => ({ name: 'text', label: 'What you tell them', type: 'textarea', max }) as const;

/** The buttons that move a dispute on: hearing the other side, and deciding. */
export function DisputeActions({
  id,
  name,
  of: d,
  me,
}: {
  id: string;
  name: string;
  of: DisputeEvidence;
  me: AdminUser;
}) {
  if (d.decision || d.sideOf) return null;
  const asked = new Set(d.sides.map((s) => s.role));
  const others = (['customer', 'business', 'rider'] as const).filter((r) => !asked.has(r));
  // Settled by an appeal, a limit or a pause is lifted on the person's own page first.
  const account = d.appeal !== null && d.appeal.about !== 'dispute';
  return (
    <>
      {d.order && others.length > 0 && !d.appeal && (
        <Act
          action="dispute.ask"
          id={id}
          label="Ask the other side"
          title="Whose side do you want to hear?"
          note="They get a message and answer in their own app, with photos if they have any. Don’t name the person who complained."
          fields={[
            { name: 'who', label: 'Who', type: 'select', options: others.map((r) => [r, FAULT[r]]) },
            { name: 'text', label: 'Your question', type: 'textarea', max: 600 },
          ]}
          done="Asked"
        />
      )}
      {!d.appeal?.whyNot && (
        <Act
          action="dispute.decide"
          id={id}
          label="Decide"
          kind="green"
          title={`Decide what ${name} asked`}
          note="Look at the record first. A decision is final on this page, and they can appeal once to somebody else."
          fields={[
            {
              name: 'decision',
              label: 'Decision',
              type: 'select',
              options: DECIDABLE.map((k) => [k, DISPUTE_DECISIONS[k]]),
            },
            {
              name: 'atFault',
              label: 'Whose fault was it?',
              type: 'select',
              options: Object.entries(FAULT),
              value: 'nobody',
            },
            { ...sayTo(), note: 'They read this word for word.' },
            ...(d.order && !account && d.order.refundable > 0
              ? [
                  {
                    name: 'refund',
                    label: 'Money back to recommend (KSh)',
                    type: 'number' as const,
                    empty: 'omit' as const,
                    note: `Up to ${ksh(d.order.refundable)}. Someone else, who may approve refunds, decides.`,
                    when: { name: 'decision', is: ['upheld', 'partly'] },
                  },
                ]
              : []),
          ]}
          done="Decided"
        />
      )}
      {me.sections.includes('refunds') && d.order && d.order.refunds.length > 0 && (
        <Link className="btn" href="/refunds">
          Refund requests
        </Link>
      )}
    </>
  );
}

/** What KIOSK has on record about a dispute, so that a decision rests on more than two stories. */
export function Evidence({ id, of: d }: { id: string; of: DisputeEvidence }) {
  return (
    <>
      {d.appeal && (
        <p className={`card mb-5 ${d.appeal.whyNot ? 'border-orange' : ''}`}>
          <strong>An appeal. </strong>
          {d.appeal.of ? (
            <>
              {'Against the decision on '}
              <Link className="link" href={`/disputes/${d.appeal.of.id}`}>
                {d.appeal.of.reference}
              </Link>
              {'. '}
            </>
          ) : (
            `Against ${d.appeal.about === 'limits' ? 'limits on an account' : 'a pause'}. `
          )}
          {d.appeal.madeBy && `${d.appeal.madeBy} decided that. `}
          {d.appeal.whyNot}
          {d.appeal.still && ` ${d.appeal.still}`}
        </p>
      )}
      {d.sideOf && (
        <p className="card mb-5">
          {'This is one side’s answer in '}
          <Link className="link" href={`/disputes/${d.sideOf.id}`}>
            {d.sideOf.reference}
          </Link>
          . Decide it there.
        </p>
      )}
      {d.decision && (
        <p className="card mb-5 border-green">
          <strong>{DISPUTE_DECISIONS[d.decision]}. </strong>
          {[
            d.atFault && `At fault: ${FAULT[d.atFault].toLowerCase()}`,
            d.decidedBy && `decided by ${d.decidedBy}`,
          ]
            .filter(Boolean)
            .join(', ')}
          {d.appealedIn && (
            <>
              {'. Appealed in '}
              <Link className="link" href={`/disputes/${d.appealedIn.id}`}>
                {d.appealedIn.reference}
              </Link>
            </>
          )}
        </p>
      )}
      {d.facts.length > 0 && (
        <Section title="What the record says" note="From KIOSK’s own records, not from anyone’s story.">
          <ul className="card divide-y divide-line py-1">
            {d.facts.map((f, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                <span className="max-w-prose">{f.text}</span>
                {f.supports && <Chip tone="navy">{`Speaks for ${FAULT[f.supports].toLowerCase()}`}</Chip>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Photos and papers" note="Opening one is recorded.">
        {d.files.length ? (
          <ul className="card divide-y divide-line py-1">
            {d.files.map((f, i) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-semibold">{`${f.pdf ? 'Paper' : 'Photo'} ${i + 1}`}</p>
                  <p className="text-xs text-muted">{`From ${f.from.replace(/^The /, 'the ')} · ${when(f.at)}`}</p>
                </div>
                <Act action="document.dispute" id={`${id}:${f.id}`} label="Open" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="card text-muted">Nothing was sent.</p>
        )}
      </Section>
      {d.sides.length > 0 && (
        <Section title="The other sides">
          <Table cols={['Who', 'Reference', 'Answer']} count={d.sides.length} empty="">
            {d.sides.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className="font-semibold">{s.name}</span>
                  <div className="text-xs text-muted">{words(s.role)}</div>
                </td>
                <td>
                  <Link className="link" href={`/disputes/${s.id}`}>
                    {s.reference}
                  </Link>
                </td>
                <td>
                  <Chip tone={s.answered ? 'green' : 'orange'}>{s.answered ? 'Answered' : 'Not yet'}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
      {d.order && (
        <>
          <Section
            title="Every step of the order"
            note="Written by the database as it happened. Nobody can change or remove a line."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {d.order.photo && <Act action="order.photo" id={d.order.id} label="See delivery photo" />}
                {d.order.trail === 'open' && (
                  <Act
                    action="dispute.trail"
                    id={id}
                    label="Where the rider went"
                    title="See where the rider went?"
                    note="Their phone’s positions during this delivery. Your look is recorded."
                    yes="Show it"
                  />
                )}
                {d.order.trail === 'hidden' && (
                  <span className="text-[13px] text-muted">
                    There’s a trail of the rider. Your role can’t open it.
                  </span>
                )}
              </div>
            }
          >
            <Steps events={d.order.events} />
          </Section>
          <Section
            title="Money"
            note="A payment counts only once the provider has confirmed it to our server."
          >
            <Table
              cols={['When', 'What', 'Receipt', '#Amount', 'Status']}
              count={d.order.payments.length + d.order.refunds.length}
              empty={d.order.cash ? 'Cash at the door, and no refunds.' : 'No payment and no refunds.'}
            >
              {d.order.payments.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{when(p.at)}</td>
                  <td>
                    Payment
                    {p.verifiedAt && (
                      <div className="text-xs text-muted">{`Checked with the provider ${when(p.verifiedAt)}`}</div>
                    )}
                    {p.simulated && <div className="text-xs text-muted">Practice payment, no real money</div>}
                  </td>
                  <td>{p.receipt ?? '–'}</td>
                  <td className="num">{ksh(p.amount)}</td>
                  <td>
                    <Chip tone={tone(p.status)}>{words(p.status)}</Chip>
                  </td>
                </tr>
              ))}
              {d.order.refunds.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{when(r.at)}</td>
                  <td>
                    Refund
                    <div className="text-xs text-muted">{r.reason}</div>
                  </td>
                  <td>–</td>
                  <td className="num">{ksh(-r.amount)}</td>
                  <td>
                    <Chip tone={tone(r.status)}>{words(r.status)}</Chip>
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="Everything said about this order">
            <Table
              cols={['When', 'From', 'To', 'Words']}
              count={d.order.messages.length}
              empty="Nobody has written."
            >
              {d.order.messages.map((m, i) => (
                <tr key={i} className="align-top">
                  <td className="whitespace-nowrap">{when(m.at)}</td>
                  <td>{m.from}</td>
                  <td>
                    {m.to}
                    <div className="text-xs text-muted">{m.how}</div>
                  </td>
                  <td className="max-w-md whitespace-pre-wrap">{m.text}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </>
      )}
    </>
  );
}

export const Earlier = ({ of: d }: { of: DisputeEvidence }) => (
  <Section title="Their earlier disputes">
    <div className="card">
      <Facts
        rows={[
          ...(d.category ? [['About', DISPUTE_CATEGORIES[d.category].label] as [string, string]] : []),
          ['Made before', whole(d.earlier.made)],
          ['We agreed', whole(d.earlier.agreed)],
          ['We didn’t agree', whole(d.earlier.notAgreed)],
        ]}
      />
      <p className="mt-2 text-xs text-muted">
        Earlier ones say little about this one. Decide on its own record.
      </p>
    </div>
  </Section>
);

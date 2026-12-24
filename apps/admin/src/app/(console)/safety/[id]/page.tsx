import { CASE_OUTCOMES, SUBJECTS } from '@kiosk/shared-types';
import { adminCase } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { PRIORITY, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Head, Section } from '@/ui/parts';
import { CaseLines, History, options, REASON, Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Case' };

export default async function CasePage({ params }: PageProps<'/safety/[id]'>) {
  const { id } = await params;
  const [c, me] = await Promise.all([load(`/cases/${id}`, adminCase), whoAmI()]);
  const open = c.status !== 'closed';
  const decides = me.powers.includes('safety');
  const act = { action: 'case.act', id: c.id } as const;
  return (
    <>
      <Head title={`${c.number} ${c.title}`} note={`Opened by ${c.openedBy} · ${when(c.at)}`}>
        {open ? (
          <>
            <Act
              {...act}
              label="Add a note"
              fixed={{ action: 'note' }}
              title="Note"
              fields={[{ name: 'text', label: 'Note', type: 'textarea', max: 1000 }]}
            />
            <Act
              {...act}
              label="Add evidence"
              fixed={{ action: 'evidence' }}
              title="Evidence"
              note="Say what it shows. Link a record so the next person can check it."
              fields={[
                { name: 'text', label: 'What it shows', type: 'textarea', max: 1000 },
                {
                  name: 'linkKind',
                  label: 'Linked record',
                  type: 'select',
                  options: [['', 'None'], ...options(SUBJECTS)],
                  empty: 'omit',
                },
                {
                  name: 'linkId',
                  label: 'Its ID',
                  max: 60,
                  empty: 'omit',
                  note: 'Shown at the top of each record.',
                },
              ]}
            />
            <Act
              {...act}
              label="Assign"
              fixed={{ action: 'assign' }}
              title="Who handles this?"
              fields={[
                { name: 'to', label: 'Person', type: 'select', options: c.staff.map((s) => [s.id, s.name]) },
              ]}
            />
            <Act
              {...act}
              label={c.status === 'open' ? 'Start or escalate' : 'Change status'}
              fixed={{ action: 'status' }}
              title="Change the status"
              fields={[
                {
                  name: 'status',
                  label: 'Status',
                  type: 'select',
                  options: [
                    ['investigating', 'Investigating'],
                    ['escalated', 'Escalated'],
                  ],
                },
                REASON,
              ]}
            />
            {decides && (
              <Act
                {...act}
                label="Close with a decision"
                kind="green"
                fixed={{ action: 'close' }}
                title="What did you decide?"
                note="Closing records the decision. Suspend or limit the account on its own page first, so that is recorded too."
                fields={[
                  { name: 'outcome', label: 'Outcome', type: 'select', options: options(CASE_OUTCOMES) },
                  { ...REASON, note: 'What the evidence showed.' },
                ]}
              />
            )}
          </>
        ) : (
          decides && (
            <Act
              {...act}
              label="Open it again"
              fixed={{ action: 'reopen' }}
              title="Open this case again?"
              fields={[REASON]}
            />
          )
        )}
      </Head>
      <div className="mb-5 flex flex-wrap gap-2">
        <Chip tone={tone(c.status)}>{words(c.status)}</Chip>
        <Chip tone={PRIORITY[c.priority]}>{words(c.priority)} priority</Chip>
        <Chip tone={c.owner ? 'navy' : 'orange'}>{c.owner ?? 'Nobody yet'}</Chip>
      </div>
      {c.outcome && (
        <p className="card mb-5 border-green">
          <strong>{words(c.outcome)}. </strong>
          {c.decision}
          {c.closedAt && <span className="text-muted">{` ${c.closedBy ?? ''}, ${when(c.closedAt)}`}</span>}
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Evidence and notes">
          <ol className="space-y-2">
            {!c.events.some((e) => e.text === c.summary) && (
              <li className="card">
                <p className="text-xs text-muted">What was reported</p>
                <p className="mt-1 whitespace-pre-wrap">{c.summary}</p>
              </li>
            )}
            {c.events.map((e, i) => (
              <li key={i} className="card py-2.5">
                <p className="text-xs text-muted">{`${words(e.kind)} · ${e.by} · ${when(e.at)}`}</p>
                <p className="mt-1 whitespace-pre-wrap">{e.text}</p>
                {e.link && (
                  <p className="mt-1 text-[13px]">
                    <Record
                      kind={e.link.kind}
                      id={e.link.id}
                    >{`See the ${words(e.link.kind).toLowerCase()}`}</Record>
                  </p>
                )}
              </li>
            ))}
          </ol>
        </Section>
        <div>
          <Section title="About">
            <div className="card">
              <Facts
                rows={[
                  [
                    words(c.subject.kind),
                    <Record key="s" kind={c.subject.kind} id={c.subject.id}>
                      {c.subject.name}
                    </Record>,
                  ],
                  ['Kind', words(c.kind)],
                  ...(c.order
                    ? [
                        [
                          'Order',
                          <Record key="o" kind="order" id={c.order.id}>
                            #{c.order.number}
                          </Record>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                  ...(c.ticketId
                    ? [
                        [
                          'Ticket',
                          <Link key="t" className="link" href={`/support/${c.ticketId}`}>
                            Open it
                          </Link>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                ]}
              />
            </div>
          </Section>
          <Section title="Other cases about them">
            <CaseLines rows={c.others} />
          </Section>
        </div>
      </div>
      <History kind="case" id={c.id} />
    </>
  );
}

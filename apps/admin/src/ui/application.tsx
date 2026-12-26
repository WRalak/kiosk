import { APPLICATION_CHECKS, APPLICATION_STATUS_LABELS } from '@kiosk/shared-types';
import { adminApplication, type AdminApplication, type AdminUser } from '@kiosk/validation';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, opensFor, recordPath, tone, when } from '@/lib/format';
import { Act } from './act';
import { DOCUMENTS } from './documents';
import { Chip, Head, Section, Stat, Stats } from './parts';
import { PinMap } from './pin-map';
import { History, Reveal } from './record';
import { Updates } from './updates';

const TO_THEM = {
  name: 'note',
  label: 'Message to the applicant',
  type: 'textarea',
  max: 300,
  note: 'They see this in their app and get it as a notification or SMS.',
} as const;

/** One registration: what they sent, what to look at, what has happened, and what can be done now. */
export async function Application({ id, path }: { id: string; path: string }) {
  const [a, me] = await Promise.all([load(`/applications/${id}`, adminApplication), whoAmI()]);
  const own = a.subjectId && recordPath(a.role, a.subjectId);
  return (
    <>
      <p className="mb-2">
        <Link className="link" href={path}>
          ← All {a.role} applications
        </Link>
      </p>
      <Head
        title={a.title}
        note={`${a.reference} · ${a.kind === 'change' ? 'new details for an approved account' : 'registration'}`}
      >
        <Updates />
        <Reveal me={me} kind="application" id={a.id} name={a.title} />
        {own && a.grant === 'approved' && opensFor(me.sections, own) && (
          <Link className="btn btn-small" href={own}>
            Open the {a.role}
          </Link>
        )}
      </Head>
      <Stats>
        <Stat
          label="Status"
          value={<Chip tone={tone(a.status)}>{APPLICATION_STATUS_LABELS[a.status]}</Chip>}
        />
        <Stat
          label="Sent"
          value={a.submittedAt ? `${ago(a.submittedAt)} ago` : '–'}
          note={a.submittedAt ? when(a.submittedAt) : undefined}
        />
        <Stat
          label="Checked by"
          value={a.reviewer ? 'Started' : 'Nobody yet'}
          {...(a.reviewer && { note: a.reviewer })}
        />
        <Stat
          label="Decided"
          value={a.decidedAt ? when(a.decidedAt) : 'Not yet'}
          {...(a.decidedBy && { note: a.decidedBy })}
        />
      </Stats>
      <Decide a={a} me={me} />
      {(a.gaps.length > 0 || a.flags.length > 0) && (
        <Section
          title="Look at this first"
          note="Found by comparing registrations. None of it proves anything by itself: ask, and then decide."
        >
          <ul className="space-y-2">
            {a.gaps.length > 0 && (
              <li className="card border-orange py-3">
                <p className="font-semibold">Still missing, so it can’t be approved</p>
                <p className="text-muted">{a.gaps.map((g) => g.label).join(', ')}</p>
              </li>
            )}
            {a.flags.map((f) => (
              <li key={f.title} className="card flex gap-3 py-3">
                <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-orange-text" />
                <div>
                  <p className="font-semibold">{f.title}</p>
                  {f.detail && <p>{f.detail}</p>}
                  <p className="text-[13px] text-muted">It can be innocent: {f.innocent}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section
          title="What they told us"
          note={
            a.kind === 'change'
              ? 'What would change is marked, with what is in use now.'
              : 'Numbers, emails and homes are hidden until you give a reason.'
          }
        >
          <dl className="card divide-y divide-line py-1">
            {a.facts.map((f) => (
              <div
                key={f.key}
                className={`flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 ${f.before === null ? '' : '-mx-2 rounded-lg bg-orange-tint px-2'}`}
              >
                <dt className="text-muted">{f.label}</dt>
                <dd className="max-w-full text-right font-medium wrap-break-word">
                  {f.value}
                  {f.before !== null && (
                    <span className="block text-[13px] font-normal">Now: {f.before}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
        <div>
          <Section title="Documents" note="Each opens for five minutes, and is recorded.">
            {a.documents.length ? (
              <ul className="card divide-y divide-line py-1">
                {a.documents.map((d) => (
                  <li key={d.type} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-semibold">{DOCUMENTS[d.type]}</p>
                      {d.at && <p className="text-xs text-muted">Sent {when(d.at)}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {d.isNew && <Chip tone="orange">New</Chip>}
                      {mayDecide(me, a) && (
                        <Act action="document.application" id={a.id} label="Open" fixed={{ type: d.type }} />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="card text-muted">No documents have been sent.</p>
            )}
          </Section>
          {a.role === 'business' && (
            <Section title="Where it is" note="The place they marked, among the estates KIOSK serves.">
              {a.pin ? (
                <PinMap pin={a.pin} name={a.title} />
              ) : (
                <p className="card text-muted">They haven’t marked it on the map.</p>
              )}
            </Section>
          )}
        </div>
      </div>
      <Section title="Everything that happened" note="Newest first. Nobody can change it.">
        <ol className="card divide-y divide-line py-1">
          {a.events.map((e, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
              <div className="min-w-0">
                <Chip tone={tone(e.status)}>{APPLICATION_STATUS_LABELS[e.status]}</Chip>
                {e.note && <p className="mt-1.5">Told them: {e.note}</p>}
                {e.detail && <p className="mt-1 text-[13px] text-muted">{e.detail}</p>}
              </div>
              <p className="text-right text-[13px] text-muted">
                {when(e.at)}
                <br />
                {e.by}
              </p>
            </li>
          ))}
        </ol>
      </Section>
      {a.subjectId && <History kind={a.role} id={a.subjectId} />}
    </>
  );
}

const mayDecide = (me: AdminUser, a: AdminApplication) =>
  me.powers.includes(a.role === 'business' ? 'verify_businesses' : 'verify_riders');

function Decide({ a, me }: { a: AdminApplication; me: AdminUser }) {
  const change = a.kind === 'change';
  const act = { action: 'application.act', id: a.id } as const;
  const checks = Object.entries(APPLICATION_CHECKS[a.role]) as [string, string][];
  const buttons = [
    ...(mayDecide(me, a)
      ? [
          ['submitted', 'pending_review'].includes(a.status) && (
            <Act
              key="start"
              {...act}
              label="Start checking"
              kind="navy"
              fixed={{ do: 'start' }}
              done="It’s yours. They’ve been told."
            />
          ),
          a.status === 'under_verification' && (
            <Act
              key="approve"
              {...act}
              label={change ? 'Approve the new details' : 'Approve'}
              kind="green"
              why={
                a.gaps.length > 0 &&
                `Still missing: ${a.gaps.map((g) => g.label).join(', ')}. Ask for it first.`
              }
              fixed={{ do: 'approve' }}
              title={change ? `Approve ${a.title}’s new details?` : `Approve ${a.title}?`}
              note={
                change
                  ? 'They come into use at once.'
                  : a.role === 'business'
                    ? 'They can open the shop and get orders straight away.'
                    : 'They can go online and take deliveries straight away.'
              }
              fields={[
                {
                  name: 'checked',
                  label: 'I have checked each of these',
                  type: 'many',
                  options: checks,
                  note: 'What you tick is kept with your name.',
                },
              ]}
              done="Approved"
            />
          ),
          ['pending_review', 'under_verification'].includes(a.status) && (
            <Act
              key="ask"
              {...act}
              label="Ask for more"
              fixed={{ do: 'ask' }}
              title="What do they need to send or correct?"
              fields={[
                TO_THEM,
                {
                  name: 'asked',
                  label: 'Mark these in their form',
                  type: 'many',
                  options: [
                    ...a.documents.map((d) => [d.type, DOCUMENTS[d.type]] as [string, string]),
                    ...a.gaps
                      .filter((g) => !a.documents.some((d) => d.type === g.key))
                      .map((g) => [g.key, g.label] as [string, string]),
                    ...a.facts
                      .filter((f) => !a.gaps.some((g) => g.key === f.key))
                      .map((f) => [f.key, f.label] as [string, string]),
                  ],
                },
              ]}
              yes="Send"
              done="Sent"
            />
          ),
          ['pending_review', 'under_verification', 'info_required'].includes(a.status) && (
            <Act
              key="reject"
              {...act}
              label="Reject"
              kind="red"
              fixed={{ do: 'reject' }}
              title={change ? 'Why can’t these details be used?' : `Why can’t ${a.title} be approved?`}
              note={
                change
                  ? 'The approved details stay in use.'
                  : 'They can put it right and apply again. If something is only missing, ask for more instead.'
              }
              fields={[TO_THEM]}
              done="Rejected"
            />
          ),
        ]
      : []),
    ...(me.powers.includes('suspend') && !change
      ? [
          a.status === 'approved' && (
            <Act
              key="suspend"
              {...act}
              label="Suspend"
              kind="red"
              fixed={{ do: 'suspend' }}
              title={`Suspend ${a.title}?`}
              note={
                a.role === 'business'
                  ? 'Customers stop seeing it at once. Orders already accepted go ahead, and money owed stays owed.'
                  : 'They get no new deliveries. One they are on goes ahead, and money owed stays owed.'
              }
              fields={[TO_THEM]}
              done="Suspended"
            />
          ),
          ['suspended', 'deactivated'].includes(a.status) && (
            <Act
              key="reactivate"
              {...act}
              label="Reactivate"
              kind="green"
              fixed={{ do: 'reactivate' }}
              title={`Let ${a.title} work again?`}
              fields={[TO_THEM]}
              done="Reactivated"
            />
          ),
          ['approved', 'suspended'].includes(a.status) && (
            <Act
              key="deactivate"
              {...act}
              label="Deactivate"
              fixed={{ do: 'deactivate' }}
              kind="red"
              title={`Close ${a.title}’s ${a.role} account?`}
              note="The app closes for them and they can’t register again. Records and money owed stay. Staff can reactivate it."
              fields={[TO_THEM]}
              done="Deactivated"
            />
          ),
        ]
      : []),
  ].filter(Boolean);
  const says: Partial<Record<AdminApplication['status'], string>> = {
    pending_review: 'Start checking first. They’re told that somebody is looking.',
    under_verification: 'Open each document and compare it with what they typed before you approve.',
    info_required: 'Waiting for the applicant to send what was asked.',
    rejected: 'It comes back here if they put it right and send it again.',
  };
  return (
    <Section title="What happens next" note={says[a.status]}>
      {a.note && <p className="mb-3">Last told them: {a.note}</p>}
      {a.status === 'info_required' && a.asked.length > 0 && (
        <p className="mb-3 text-muted">Asked for: {a.asked.join(', ')}</p>
      )}
      {buttons.length ? (
        <div className="flex flex-wrap gap-2">{buttons}</div>
      ) : (
        <p className="text-muted">
          {['info_required', 'rejected'].includes(a.status)
            ? 'Nothing to do now.'
            : 'Your role can read this but can’t decide it.'}
        </p>
      )}
    </Section>
  );
}

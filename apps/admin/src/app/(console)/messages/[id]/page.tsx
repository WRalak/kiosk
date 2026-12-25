import { LANGUAGES, type Language } from '@kiosk/shared-types';
import { adminMessage } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { categoryLabel, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Head, Section } from '@/ui/parts';
import { History, REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Message' };
const ACTIVITY = {
  any: 'Everyone',
  new: 'New in the last 30 days',
  active: 'Active in the last 30 days',
  quiet: 'Quiet for 30 days',
};

export default async function Message({ params }: PageProps<'/messages/[id]'>) {
  const { id } = await params;
  const [m, me] = await Promise.all([load(`/messages/${id}`, adminMessage), whoAmI()]);
  const may = me.powers.includes('messages');
  const r = m.reach;
  const reached = r ? r.push + r.sms : 0;
  const title = (m.texts.en ?? Object.values(m.texts)[0])?.title ?? 'Message';
  return (
    <>
      <Head title={title} note={`${words(m.kind)} written by ${m.by}, ${when(m.at)}`}>
        {may && (
          <>
            {m.status === 'draft' && (
              <Act
                action="message.test"
                id={m.id}
                label="Send a test"
                title="Send it to one number"
                fields={[{ name: 'phone', label: 'Phone', max: 16, note: 'Yours or a colleague’s.' }]}
              />
            )}
            {m.status === 'draft' && m.testedAt && r && reached > 0 && (
              <Act
                action="message.send"
                id={m.id}
                label={r.needsSecond ? `Ask to send to ${whole(reached)}` : `Send to ${whole(reached)}`}
                kind="navy"
                fixed={{ people: r.people }}
                title={`Send to ${whole(reached)} ${reached === 1 ? 'person' : 'people'}?`}
                note={`${whole(r.push)} by notification and ${whole(r.sms)} by SMS.${r.nowhere ? ` Another ${whole(r.nowhere)} can’t be reached.` : ''} It can’t be taken back once it arrives.`}
                fields={[
                  {
                    name: 'at',
                    label: 'When',
                    type: 'datetime',
                    empty: 'omit',
                    note: r.quietUntil
                      ? `Leave empty to send at ${when(r.quietUntil)}, after quiet hours.`
                      : 'Leave empty to send now.',
                  },
                  REASON,
                ]}
                done="On its way"
              />
            )}
            {['draft', 'waiting', 'scheduled', 'sending'].includes(m.status) && (
              <Act
                action="message.cancel"
                id={m.id}
                label={m.status === 'draft' ? 'Discard' : 'Stop it'}
                kind="red"
                title="Stop this message?"
                note="People who already have it keep it."
                fields={[REASON]}
                done="Stopped"
              />
            )}
          </>
        )}
      </Head>
      <div className="mb-5">
        <Chip tone={tone(m.status)}>{words(m.status)}</Chip>
        {m.status === 'draft' && (
          <p className="mt-2 text-[13px] text-muted">
            {m.testedAt
              ? `A test arrived ${when(m.testedAt)}. It can be sent.`
              : 'Send a test to your own phone first. It can go to everyone once a test has arrived.'}
          </p>
        )}
      </div>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <div>
          <Section title="Words">
            <div className="space-y-3">
              {Object.entries(m.texts).map(([code, x]) => (
                <div key={code} className="card">
                  <p className="text-xs text-muted">{LANGUAGES[code as Language].name}</p>
                  <p className="mt-1 font-bold">{x.title}</p>
                  <p>{x.body}</p>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Audience">
            <div className="card">
              <Facts
                rows={[
                  ['To', words(m.audience.to)],
                  ['Who among them', ACTIVITY[m.audience.activity]],
                  ['Neighbourhoods', m.audience.estates.join(', ') || 'All'],
                  ...(m.audience.to === 'business'
                    ? [
                        ['Categories', m.audience.categories.map(categoryLabel).join(', ') || 'All'] as [
                          string,
                          string,
                        ],
                      ]
                    : []),
                  ['By SMS too', m.sms ? 'Yes' : 'No'],
                ]}
              />
            </div>
          </Section>
        </div>
        <div>
          {r && (
            <Section
              title={`Reaches ${whole(reached)} of ${whole(r.people)} people`}
              note="Counted just now."
            >
              <div className="card">
                <Facts
                  rows={[
                    ['By notification', whole(r.push)],
                    ['By SMS', whole(r.sms)],
                    ['Can’t be reached: notifications are off', whole(r.nowhere)],
                    ['Left out: didn’t agree to offers', whole(r.noConsent)],
                    ['Left out: had enough this week', whole(r.tooMany)],
                    ['Left out: account restricted', whole(r.limited)],
                  ]}
                />
                {reached === 0 && (
                  <p className="mt-2 font-semibold text-red-dark">
                    Nobody here can be reached. Write it again with SMS ticked, or choose other people.
                  </p>
                )}
                {r.needsSecond && (
                  <p className="mt-2 font-semibold">This many people needs a second person’s yes.</p>
                )}
              </div>
            </Section>
          )}
          {!['draft', 'waiting'].includes(m.status) && (
            <Section title="Delivery">
              <div className="card">
                <Facts
                  rows={[
                    ['Agreed number of people', m.agreed === null ? '–' : whole(m.agreed)],
                    ['Starts', m.scheduledFor ? when(m.scheduledFor) : '–'],
                    ['Finished', m.finishedAt ? when(m.finishedAt) : 'Not yet'],
                    ['Sent as a notification', whole(m.copies.push)],
                    ['Sent by SMS', whole(m.copies.sms)],
                    ['Not reached: notifications are off', whole(m.copies.nowhere)],
                    ['Failed', whole(m.copies.failed)],
                    ['Still to go', whole(m.copies.sending)],
                  ]}
                />
                <p className="mt-2 text-xs text-muted">
                  Sent means the phone company or notification service took it. Neither says it was read.
                </p>
              </div>
            </Section>
          )}
        </div>
      </div>
      <History kind="message" id={m.id} />
    </>
  );
}

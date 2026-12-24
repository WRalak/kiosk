import { adminSupportTimes } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ago, minutes, whole, words } from '@/lib/format';
import { Chip, Head, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Response times' };

export default async function Times() {
  const t = await load('/support-times', adminSupportTimes);
  return (
    <>
      <Head
        title="Response times"
        note={`The last ${t.days} days. Each time is the middle one, so one slow ticket doesn’t hide the rest.`}
      />
      <Stats>
        <Stat label="First reply" value={minutes(t.firstReply)} note={`${whole(t.answered)} answered`} />
        <Stat label="Resolution" value={minutes(t.resolution)} note={`${whole(t.resolved)} resolved`} />
        <Stat
          label="Open now"
          value={whole(t.open)}
          note={t.oldest ? `Oldest ${ago(t.oldest)}` : 'None waiting'}
          tone={t.open ? 'orange' : 'green'}
        />
        <Stat label="Opened again" value={whole(t.reopened)} />
      </Stats>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="By person">
          <Table
            cols={['Name', '#Open', '#Resolved']}
            count={t.byPerson.length}
            empty="Nobody has taken a ticket."
          >
            {t.byPerson.map((p) => (
              <tr key={p.name}>
                <td className="font-semibold">{p.name}</td>
                <td className="num">{whole(p.open)}</td>
                <td className="num">{whole(p.resolved)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section
          title="What people write about"
          note="A topic that keeps growing is a fix waiting to be made."
        >
          <Table
            cols={['Topic', '#These 30 days', '#The 30 before']}
            count={t.topics.length}
            empty="No tickets in 60 days."
          >
            {t.topics.map((x) => (
              <tr key={x.topic}>
                <td className="font-semibold">{words(x.topic)}</td>
                <td className="num">{whole(x.now)}</td>
                <td className="num">{whole(x.before)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="How replies reach people">
          <Table cols={['Channel', 'Details', 'Status']} count={t.channels.length} empty="">
            {t.channels.map((c) => (
              <tr key={c.name}>
                <td className="font-semibold">{c.name}</td>
                <td className="text-muted">{c.detail}</td>
                <td>
                  <Chip tone={c.on ? 'green' : 'grey'}>{c.on ? 'On' : 'Not connected'}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

import { adminMessages } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { listQuery, search, tone, when, whole, words } from '@/lib/format';
import { Chip, Facts, Filters, Head, Pager, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Messages' };

export default async function Messages({ searchParams }: PageProps<'/messages'>) {
  const query = listQuery(await searchParams);
  const [d, me] = await Promise.all([load(`/messages${search(query)}`, adminMessages), whoAmI()]);
  return (
    <>
      <Head
        title="Messages"
        note="To customers, businesses and riders. Nothing goes out before you’ve seen how many people it reaches."
      >
        {me.powers.includes('messages') && (
          <Link className="btn btn-navy" href="/messages/new">
            Write a message
          </Link>
        )}
      </Head>
      <Filters
        path="/messages"
        query={query}
        searchable={false}
        views={[
          ['all', 'All'],
          ['announcement', 'Announcements'],
          ['promotion', 'Offers'],
          ['draft', 'Drafts'],
          ['waiting', 'Waiting for approval'],
          ['scheduled', 'Scheduled'],
          ['sending', 'Sending'],
          ['sent', 'Sent'],
          ['cancelled', 'Cancelled'],
        ]}
      />
      <Table
        cols={['Message', 'To', 'Written by', '#Notification', '#SMS', '#Not reached', 'Status']}
        count={d.rows.length}
        empty="No messages."
      >
        {d.rows.map((m) => {
          const text = m.texts.en ?? Object.values(m.texts)[0];
          return (
            <tr key={m.id}>
              <td className="max-w-md">
                <Link className="font-bold hover:underline" href={`/messages/${m.id}`}>
                  {text?.title}
                </Link>
                <div className="truncate text-xs text-muted">{`${words(m.kind)} · ${text?.body ?? ''}`}</div>
              </td>
              <td>
                {words(m.audience.to)}
                {m.agreed !== null && <div className="text-xs text-muted">{whole(m.agreed)} people</div>}
              </td>
              <td>
                {m.by}
                <div className="text-xs text-muted">{when(m.at)}</div>
              </td>
              <td className="num">{whole(m.copies.push)}</td>
              <td className="num">{whole(m.copies.sms)}</td>
              <td className="num">{whole(m.copies.nowhere + m.copies.failed)}</td>
              <td>
                <Chip tone={tone(m.status)}>{words(m.status)}</Chip>
                {m.status === 'scheduled' && m.scheduledFor && (
                  <div className="text-xs text-muted">{when(m.scheduledFor)}</div>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
      <Pager path="/messages" query={query} total={d.total} pageSize={d.pageSize} />
      <div className="mt-7 grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Channels">
          <Table cols={['Channel', 'Details', 'Status']} count={d.channels.length} empty="">
            {d.channels.map((c) => (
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
        <Section title="Limits">
          <div className="card">
            <Facts
              rows={[
                ['Said no to promotions', whole(d.suppressed.optedOut)],
                ['Never asked, so never sent one', whole(d.suppressed.neverAsked)],
                ['Promotions for one person in 7 days', `At most ${d.limits.promotionsPerWeek}`],
                ['Quiet hours', `${d.limits.quietFrom} to ${d.limits.quietTo}`],
                ['Needs a second person', `Over ${whole(d.limits.messageOver)} people`],
              ]}
            />
          </div>
        </Section>
      </div>
    </>
  );
}

import { formatPhone } from '@kiosk/utilities';
import { adminTickets } from '@kiosk/validation';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ago, listQuery, search, words } from '@/lib/format';
import { Act } from './act';
import { Chip, Filters, Head, Pager, Stat, Stats } from './parts';

export async function Tickets({
  section,
  title,
  note,
  params,
}: {
  section: 'support' | 'disputes';
  title: string;
  note: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const query = listQuery(params, 'open');
  const d = await load(`/${section}${search(query)}`, adminTickets);
  const action = `ticket.${section}` as const;
  return (
    <>
      <Head title={title} note={note} />
      <Stats>
        <Stat label="Open" value={d.open} />
        <Stat label="Resolved today" value={d.resolvedToday} />
      </Stats>
      <Filters
        path={`/${section}`}
        query={query}
        searchable={false}
        views={[
          ['open', 'Open'],
          ['resolved', 'Resolved'],
          ['every', 'All'],
        ]}
      />
      {!d.rows.length && <p className="card py-10 text-center text-muted">Nothing here.</p>}
      <div className="space-y-3">
        {d.rows.map((t) => (
          <article key={t.id} className="card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2>{t.from}</h2>
                <p className="text-[13px] text-muted">
                  {`${words(t.role)} · ${formatPhone(t.phone)} · ${ago(t.at)} ago`}
                  {t.orderId && (
                    <>
                      {' · '}
                      <Link className="link" href={`/orders/${t.orderId}`}>
                        #{t.order}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                <Chip tone={t.owner ? 'navy' : 'orange'}>{t.owner ?? 'Nobody yet'}</Chip>
                <Chip tone={t.status === 'open' ? 'yellow' : 'green'}>{words(t.status)}</Chip>
              </div>
            </div>
            <p className="my-3 whitespace-pre-wrap">{t.message}</p>
            {t.reply && (
              <p className="mb-3 rounded-xl bg-surface p-3">
                <strong>KIOSK: </strong>
                {t.reply}
              </p>
            )}
            {t.outcome && (
              <p className="mb-3 text-[13px]">
                <strong>Outcome: </strong>
                {t.outcome}
              </p>
            )}
            {t.status === 'open' && (
              <div className="flex flex-wrap gap-2">
                {!t.owner && <Act action={action} id={t.id} label="Take it" fixed={{ action: 'take' }} />}
                <Act
                  action={action}
                  id={t.id}
                  label="Reply"
                  kind="navy"
                  fixed={{ action: 'reply' }}
                  title={`Reply to ${t.from}`}
                  fields={[
                    {
                      name: 'text',
                      label: 'Message',
                      type: 'textarea',
                      max: 400,
                      note: 'Sent to their phone.',
                    },
                  ]}
                  done="Sent"
                />
                {section === 'support' && (
                  <Act
                    action={action}
                    id={t.id}
                    label="Make it a dispute"
                    fixed={{ action: 'dispute' }}
                    done="Moved to disputes"
                  />
                )}
                <Act
                  action={action}
                  id={t.id}
                  label="Resolve"
                  kind="green"
                  fixed={{ action: 'resolve' }}
                  title="How was this resolved?"
                  fields={[
                    {
                      name: 'text',
                      label: 'Outcome',
                      type: 'textarea',
                      max: 300,
                      note: 'They get this too.',
                    },
                  ]}
                  done="Resolved"
                />
              </div>
            )}
          </article>
        ))}
      </div>
      <Pager path={`/${section}`} query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

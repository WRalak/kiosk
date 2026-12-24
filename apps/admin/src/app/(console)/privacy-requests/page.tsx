import { adminPrivacy } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { date, listQuery, search, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Filters, Head, Pager, Section, Stat, Stats, Table } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Privacy requests' };

export default async function Privacy({ searchParams }: PageProps<'/privacy-requests'>) {
  const query = listQuery(await searchParams, 'open');
  const [d, me] = await Promise.all([load(`/privacy${search(query)}`, adminPrivacy), whoAmI()]);
  const may = me.powers.includes('privacy');
  const now = new Date().toISOString();
  return (
    <>
      <Head
        title="Privacy requests"
        note="Deleting an account and handing over data always need a second person. Start one from the customer’s page."
      />
      <Stats>
        <Stat label="Agreed to offers" value={whole(d.consent.yes)} />
        <Stat label="Said no to offers" value={whole(d.consent.no)} note="Never sent a promotion" />
        <Stat label="Never asked" value={whole(d.consent.never)} note="Never sent a promotion" />
        <Stat
          label="Accounts deleted"
          value={whole(d.deleted.finished)}
          note={`${whole(d.deleted.waiting)} being removed`}
        />
      </Stats>
      <Filters
        path="/privacy-requests"
        query={query}
        placeholder="Customer’s name"
        views={[
          ['open', 'Open'],
          ['every', 'All'],
        ]}
      />
      <Table
        cols={['Who', 'Asked for', 'How they asked', 'Answer by', 'Status', '']}
        count={d.rows.length}
        empty="No requests."
      >
        {d.rows.map((r) => {
          const late = ['open', 'ready'].includes(r.status) && r.dueAt < now;
          return (
            <tr key={r.id}>
              <td className="font-bold">
                {me.sections.includes('customers') ? (
                  <Link className="hover:underline" href={`/customers/${r.accountId}`}>
                    {r.name}
                  </Link>
                ) : (
                  r.name
                )}
                <div className="text-xs font-normal text-muted">{`Recorded by ${r.openedBy}, ${when(r.at)}`}</div>
              </td>
              <td>{r.kind === 'deletion' ? 'Deletion' : 'A copy of their data'}</td>
              <td className="max-w-72">
                {r.received}
                {r.note && <div className="text-xs text-muted">{r.note}</div>}
              </td>
              <td className={`whitespace-nowrap ${late ? 'font-bold text-red' : ''}`}>
                {date(r.dueAt)}
                {late && ' (late)'}
              </td>
              <td>
                <Chip tone={r.waiting ? 'yellow' : tone(r.status)}>
                  {r.waiting ? 'Waiting for a second person' : words(r.status)}
                </Chip>
                {r.status === 'ready' && r.readyUntil && (
                  <div className="text-xs text-muted">{`Until ${when(r.readyUntil)}`}</div>
                )}
              </td>
              <td>
                {may && (
                  <div className="flex justify-end gap-2">
                    {r.status === 'open' && !r.waiting && (
                      <>
                        <Act
                          action="privacy.act"
                          id={r.id}
                          label={r.kind === 'deletion' ? 'Ask to delete' : 'Ask to export'}
                          kind="navy"
                          fixed={{ action: 'carry_out' }}
                          title={
                            r.kind === 'deletion'
                              ? `Delete ${r.name}’s account?`
                              : `Prepare ${r.name}’s data?`
                          }
                          note={
                            r.kind === 'deletion'
                              ? 'Nothing happens until a second person agrees. Then every session ends and personal data goes within 30 days. Payment records stay as long as the law requires.'
                              : 'Nothing happens until a second person agrees. The file can then be downloaded for three days.'
                          }
                          fields={[REASON]}
                        />
                        <Act
                          action="privacy.act"
                          id={r.id}
                          label="Refuse"
                          fixed={{ action: 'refuse' }}
                          title="Refuse this request?"
                          fields={[{ ...REASON, label: 'Why, and what you told them' }]}
                        />
                      </>
                    )}
                    {r.status === 'ready' && (
                      <>
                        <Act
                          action="privacy.file"
                          id={r.id}
                          label="Download"
                          kind="navy"
                          title={`Download ${r.name}’s data?`}
                          note="Everything KIOSK holds about them. Send it only to them, then delete your copy."
                          fields={[REASON]}
                          done="Downloaded"
                        />
                        <Act action="privacy.delivered" id={r.id} label="They have it" done="Finished" />
                      </>
                    )}
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
      <Pager path="/privacy-requests" query={query} total={d.total} pageSize={d.pageSize} />
      <div className="mt-7">
        <Section
          title="How long records are kept"
          note="Read from the program itself. Removal runs every hour."
        >
          <div className="card max-w-xl">
            <Facts rows={d.kept.map((k) => [k.what, `${whole(k.days)} days`])} />
          </div>
        </Section>
      </div>
    </>
  );
}

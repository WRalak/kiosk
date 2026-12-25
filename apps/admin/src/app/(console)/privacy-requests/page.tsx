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
              <td className={`whitespace-nowrap ${late ? 'font-bold text-red-dark' : ''}`}>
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
          title="Given to authorities"
          note="Every time the police, a court or a regulator is given someone’s details. Each needs a second person first, and stays here for good."
          action={
            may && (
              <Act
                action="disclosure.ask"
                label="Record a request"
                title="An authority asks for details"
                note="Nothing is recorded as given until a second person agrees. Don’t hand anything over before that."
                fields={[
                  {
                    name: 'askedBy',
                    label: 'Who asks',
                    max: 200,
                    note: 'The office, and the officer’s name.',
                  },
                  {
                    name: 'authority',
                    label: 'On what grounds',
                    max: 300,
                    note: 'The court order, warrant or section of law, with its number.',
                  },
                  { name: 'receivedOn', label: 'Received', type: 'datetime' },
                  {
                    name: 'accountId',
                    label: 'About which customer',
                    type: 'lookup',
                    kind: 'customer',
                    empty: 'omit',
                  },
                  {
                    name: 'disclosed',
                    label: 'What they will get',
                    type: 'textarea',
                    max: 1000,
                    note: 'Say which kinds of details, not the details themselves.',
                  },
                  {
                    name: 'told',
                    label: 'Has the person been told?',
                    type: 'select',
                    options: [
                      ['yes', 'Yes'],
                      ['not_yet', 'Not yet'],
                      ['not_allowed', 'The order forbids it'],
                    ],
                  },
                  { name: 'toldNote', label: 'When and how, or why not', max: 300 },
                ]}
              />
            )
          }
        >
          <Table
            cols={['Given', 'Who asked', 'Grounds', 'What they got', 'Person told', 'By']}
            count={d.disclosures.length}
            empty="Nothing has been given to an authority."
          >
            {d.disclosures.map((x) => (
              <tr key={x.id} className="align-top">
                <td className="whitespace-nowrap">
                  {when(x.at)}
                  <div className="text-xs text-muted">{`Asked ${date(x.receivedOn)}`}</div>
                </td>
                <td>{x.askedBy}</td>
                <td>{x.authority}</td>
                <td className="max-w-72">
                  {x.disclosed}
                  {x.accountId && me.sections.includes('customers') && (
                    <Link className="link block text-xs" href={`/customers/${x.accountId}`}>
                      See the customer
                    </Link>
                  )}
                </td>
                <td>
                  {{ yes: 'Yes', not_yet: 'Not yet', not_allowed: 'Not allowed' }[x.told]}
                  <div className="text-xs text-muted">{x.toldNote}</div>
                </td>
                <td className="text-[13px]">
                  {x.by}
                  <div className="text-xs text-muted">{`Agreed by ${x.approvedBy}`}</div>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <div className="grid items-start gap-x-5 lg:grid-cols-2">
          <Section title="How long records are kept" note="Read from the program itself.">
            <div className="card">
              <Facts rows={d.kept.map((k) => [words(k.what), `${whole(k.days)} days`])} />
            </div>
          </Section>
          <Section
            title="When old records were removed"
            note={d.purges.next ? `Next time about ${when(d.purges.next)}.` : 'It hasn’t run yet.'}
          >
            <Table
              cols={['When', '#Accounts finished', '#Records removed']}
              count={d.purges.last.length}
              empty="Not yet."
            >
              {d.purges.last.map((p) => (
                <tr key={p.at}>
                  <td>{when(p.at)}</td>
                  <td className="num">{whole(p.accounts)}</td>
                  <td className="num">{whole(p.expired)}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      </div>
    </>
  );
}

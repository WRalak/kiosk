import { RISK_KINDS, RISK_OUTCOMES } from '@kiosk/shared-types';
import { adminRisks } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { listQuery, search, when } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Section, Table } from '@/ui/parts';
import { OpenCase, REASON, Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Orders for others' };

export default async function Recipients({ searchParams }: PageProps<'/safety/recipients'>) {
  const query = listQuery(await searchParams);
  const [d, me] = await Promise.all([load(`/risks${search({ view: query.view })}`, adminRisks), whoAmI()]);
  const counts: [string, number, string?][] = [
    ['Orders for others', d.counts.orders, '/orders?view=for_others'],
    ['Gifts', d.counts.gifts, '/orders?view=gifts'],
    ['Delivered', d.counts.delivered],
    ['Couldn’t be delivered', d.counts.failed],
    ['Details changed', d.counts.changed],
    ['Waiting for a look', d.counts.waiting],
  ];
  const orders = me.sections.includes('orders');
  return (
    <>
      <Head
        title="Orders for others"
        note={`Orders sent to someone other than the buyer, over the last ${d.days} days. A sign is a question, never proof: nothing is done to anyone because of this page.`}
      />
      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {counts.map(([label, n, href]) => (
          <div key={label} className="card">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="text-2xl font-bold">
              {href && orders ? (
                <Link className="hover:underline" href={href}>
                  {n}
                </Link>
              ) : (
                n
              )}
            </dd>
          </div>
        ))}
      </dl>
      <Section title="What stood out">
        <Filters
          path="/safety/recipients"
          query={query}
          views={[
            ['open', 'Waiting for a look'],
            ['all', 'All'],
          ]}
        />
        <Table
          cols={['When', 'What happened', 'Buyer', 'Order', 'An innocent reason', '']}
          count={d.events.length}
          empty="Nothing is waiting for a look."
        >
          {d.events.map((e) => (
            <tr key={e.id} className="align-top">
              <td className="whitespace-nowrap">{when(e.at)}</td>
              <td>
                <span className="font-semibold">{RISK_KINDS[e.kind].label}</span>
                <div className="text-[13px] text-muted">{e.detail}</div>
              </td>
              <td>
                <Record kind="customer" id={e.customer.id}>
                  {e.customer.name}
                </Record>
              </td>
              <td>
                {e.order ? (
                  <Record kind="order" id={e.order.id}>
                    {`#${e.order.number}`}
                  </Record>
                ) : (
                  '–'
                )}
              </td>
              <td className="max-w-72 text-[13px] text-muted">{RISK_KINDS[e.kind].innocent}</td>
              <td>
                {e.outcome ? (
                  <>
                    <Chip tone={e.outcome === 'innocent' ? 'green' : 'orange'}>
                      {RISK_OUTCOMES[e.outcome]}
                    </Chip>
                    <div className="mt-1 max-w-60 text-[13px] text-muted">
                      {[e.note, e.reviewedBy].filter(Boolean).join(' · ')}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap justify-end gap-2">
                    <OpenCase me={me} kind="customer" id={e.customer.id} name={e.customer.name} />
                    {me.powers.includes('safety') && (
                      <Act
                        action="risk.review"
                        id={e.id}
                        label="Write what you found"
                        title={RISK_KINDS[e.kind].label}
                        note="This takes it off the list. It changes nothing for the customer."
                        fields={[
                          {
                            name: 'outcome',
                            label: 'What it was',
                            type: 'select',
                            options: Object.entries(RISK_OUTCOMES),
                          },
                          { ...REASON, label: 'What you found' },
                        ]}
                        done="Written down"
                      />
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Patterns">
        <Table
          cols={['What it looks like', 'Buyers', 'An innocent reason']}
          count={d.patterns.length}
          empty="No unusual patterns."
        >
          {d.patterns.map((p, i) => (
            <tr key={i} className="align-top">
              <td>
                <span className="font-semibold">{p.what}</span>
                <div className="text-[13px] text-muted">{p.detail}</div>
              </td>
              <td>
                <ul className="space-y-1">
                  {p.customers.map((c) => (
                    <li key={c.id}>
                      <Record kind="customer" id={c.id}>
                        {c.name}
                      </Record>
                    </li>
                  ))}
                </ul>
              </td>
              <td className="max-w-80 text-[13px] text-muted">{p.innocent}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

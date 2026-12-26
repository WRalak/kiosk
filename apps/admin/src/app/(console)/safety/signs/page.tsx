import { adminAssessments } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ago, listQuery, search, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Pager, Stat, Stats, Table } from '@/ui/parts';
import { Score } from '@/ui/score';

export const metadata: Metadata = { title: 'Warning signs' };

export default async function Signs({ searchParams }: PageProps<'/safety/signs'>) {
  const query = listQuery(await searchParams, 'open');
  const d = await load(`/assessments${search(query)}`, adminAssessments);
  return (
    <>
      <Head
        title="Warning signs"
        note="Counted every hour from what really happened. A score is a question for a person. Nothing is ever done to anyone because of one."
      >
        {d.on && <Act action="risk.count" label="Count again now" done="Counted. The list is up to date." />}
      </Head>
      {!d.on && (
        <p className="card mb-5 border-orange">
          Counting is switched off in Settings, under Warning signs. This list no longer changes.
        </p>
      )}
      <Stats>
        <Stat label="Waiting for a look" value={whole(d.open)} />
        <Stat label="Shown from a score of" value={whole(d.look)} />
        <Stat label="High from" value={whole(d.high)} note="Needs two signs or more" />
        <Stat label="Last counted" value={d.lastRun ? when(d.lastRun) : 'Not yet'} />
      </Stats>
      <Filters
        path="/safety/signs"
        query={query}
        searchable={false}
        views={[
          ['open', 'Waiting'],
          ['customer', 'Customers'],
          ['business', 'Businesses'],
          ['rider', 'Riders'],
          ['staff', 'KIOSK staff'],
          ['done', 'Looked at'],
        ]}
      />
      <Table
        cols={['Who', 'Score', 'Why', 'Since', 'Outcome']}
        count={d.rows.length}
        empty="Nobody stands out."
      >
        {d.rows.map((a) => (
          <tr key={a.id} className="align-top">
            <td>
              <Link className="font-bold hover:underline" href={`/safety/signs/${a.id}`}>
                {a.subject.name}
              </Link>
              <div className="text-xs text-muted">{words(a.subject.kind)}</div>
            </td>
            <td>
              <Score of={a} />
            </td>
            <td>
              <ul className="space-y-0.5">
                {a.signs.map((s) => (
                  <li key={s.rule}>{`${s.label} (${whole(s.count)})`}</li>
                ))}
              </ul>
            </td>
            <td className="whitespace-nowrap">{ago(a.at)}</td>
            <td>
              {a.outcome ? (
                <Chip tone={a.outcome === 'innocent' ? 'green' : 'orange'}>{words(a.outcome)}</Chip>
              ) : (
                <span className="font-semibold text-orange-text">Not looked at</span>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/safety/signs" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

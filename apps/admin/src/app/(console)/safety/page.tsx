import { adminCases } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ago, listQuery, PRIORITY, search, tone, whole, words } from '@/lib/format';
import { Chip, Filters, Head, Pager, Section, Table } from '@/ui/parts';
import { Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Trust and safety' };

export default async function Safety({ searchParams }: PageProps<'/safety'>) {
  const query = listQuery(await searchParams, 'open');
  const d = await load(`/cases${search(query)}`, adminCases);
  return (
    <>
      <Head
        title="Cases"
        note={`${whole(d.open)} open. Open one from a customer, business, rider, order or ticket.`}
      />
      <Filters
        path="/safety"
        query={query}
        placeholder="Case number or title"
        views={[
          ['open', 'Open'],
          ['mine', 'Mine'],
          ['complaints', 'Complaints'],
          ['escalated', 'Escalated'],
          ['closed', 'Closed'],
          ['every', 'All'],
        ]}
      />
      <Table
        cols={['Case', 'About', 'Kind', 'Priority', 'Handled by', 'Age', 'Status']}
        count={d.rows.length}
        empty="No cases."
      >
        {d.rows.map((c) => (
          <tr key={c.id}>
            <td>
              <Link className="font-bold hover:underline" href={`/safety/${c.id}`}>
                {c.number}
              </Link>
              <div className="text-[13px]">{c.title}</div>
            </td>
            <td>
              <Record kind={c.subject.kind} id={c.subject.id}>
                {c.subject.name}
              </Record>
              <div className="text-xs text-muted">{words(c.subject.kind)}</div>
            </td>
            <td>{words(c.kind)}</td>
            <td>
              <Chip tone={PRIORITY[c.priority]}>{words(c.priority)}</Chip>
            </td>
            <td>{c.owner ?? <span className="font-semibold text-orange-text">Nobody yet</span>}</td>
            <td className="whitespace-nowrap">{ago(c.at)}</td>
            <td>
              <Chip tone={tone(c.status)}>{words(c.status)}</Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/safety" query={query} total={d.total} pageSize={d.pageSize} />
      <div className="mt-7">
        <Section
          title="Worth a look"
          note="Patterns the program noticed. They prove nothing, and nothing is done to anyone because of one."
        >
          <Table
            cols={['Who', 'Pattern', '#Times', 'Kind']}
            count={d.signals.length}
            empty="No patterns right now."
          >
            {d.signals.map((s, i) => (
              <tr key={i}>
                <td>
                  <Record kind={s.subject.kind} id={s.subject.id}>
                    {s.subject.name}
                  </Record>
                </td>
                <td>
                  <span className="font-semibold">{s.what}</span>
                  <div className="text-[13px] text-muted">{s.detail}</div>
                </td>
                <td className="num">{whole(s.count)}</td>
                <td>{words(s.kind)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

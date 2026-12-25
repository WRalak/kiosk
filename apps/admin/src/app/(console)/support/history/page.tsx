import { adminCommunications } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { listQuery, search, when, words } from '@/lib/format';
import { Filters, Head, Pager, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Communication history' };

export default async function CommunicationHistory({ searchParams }: PageProps<'/support/history'>) {
  const query = listQuery(await searchParams);
  const d = await load(`/communications${search(query)}`, adminCommunications);
  return (
    <>
      <Head
        title="Communication history"
        note="Every reply to a ticket, and every call or message staff wrote down. Newest first."
      />
      <Filters path="/support/history" query={query} placeholder="Words" views={[]} />
      <Table
        cols={['When', 'With', 'How', 'What was said', 'By']}
        count={d.rows.length}
        empty="Nothing here."
      >
        {d.rows.map((c, i) => (
          <tr key={i}>
            <td className="whitespace-nowrap">{when(c.at)}</td>
            <td>
              {c.path ? (
                <Link className="link" href={c.path}>
                  {c.who}
                </Link>
              ) : (
                <span className="font-semibold">{c.who}</span>
              )}
              <span className="block text-xs text-muted">{words(c.kind)}</span>
            </td>
            <td>{c.how}</td>
            <td className="max-w-lg whitespace-pre-wrap">{c.text}</td>
            <td>{c.by}</td>
          </tr>
        ))}
      </Table>
      <Pager path="/support/history" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

import { adminBusinessIssues } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ago, listQuery, search, tone, whole, words } from '@/lib/format';
import { Chip, Filters, Head, Pager, Table, Who } from '@/ui/parts';

export const metadata: Metadata = { title: 'Business complaints' };

export default async function BusinessComplaints({ searchParams }: PageProps<'/businesses/complaints'>) {
  const query = listQuery(await searchParams);
  const d = await load(`/business-issues${search(query)}`, adminBusinessIssues);
  return (
    <>
      <Head
        title="Business complaints"
        note="Shops with something nobody has settled yet, longest first. A complaint is not a verdict."
      />
      <Filters path="/businesses/complaints" query={query} placeholder="Business" views={[]} />
      <Table
        cols={['Business', '#Their tickets', '#Disputed orders', '#Cases', 'Since', 'Status']}
        count={d.rows.length}
        empty="No business has anything open."
      >
        {d.rows.map((b) => (
          <tr key={b.id}>
            <td>
              <Who name={b.name} href={`/businesses/${b.id}`} />
            </td>
            <td className="num">{whole(b.tickets)}</td>
            <td className="num">{whole(b.disputes)}</td>
            <td className="num">{whole(b.cases)}</td>
            <td className="whitespace-nowrap">{ago(b.since)}</td>
            <td>
              <Chip tone={tone(b.status)}>{words(b.status)}</Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/businesses/complaints" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

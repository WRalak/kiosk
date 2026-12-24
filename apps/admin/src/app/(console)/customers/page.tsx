import { formatPhone } from '@kiosk/utilities';
import { adminCustomers } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh, listQuery, month, search, whole } from '@/lib/format';
import { Chip, Filters, Head, Pager, Table, Who } from '@/ui/parts';

export const metadata: Metadata = { title: 'Customers' };

export default async function Customers({ searchParams }: PageProps<'/customers'>) {
  const query = listQuery(await searchParams);
  const data = await load(`/customers${search(query)}`, adminCustomers);
  return (
    <>
      <Head title="Customers" note={`${whole(data.total)} accounts`} />
      <Filters
        path="/customers"
        query={query}
        placeholder="Name or phone"
        views={[
          ['all', 'All'],
          ['new', 'New this week'],
          ['frequent', 'Frequent'],
          ['flagged', 'Flagged'],
        ]}
      />
      <Table
        cols={['Customer', 'Phone', 'Estate', '#Orders', '#Spent', 'Joined', 'Status']}
        count={data.rows.length}
        empty="No customers match."
      >
        {data.rows.map((c) => (
          <tr key={c.id}>
            <td>
              <Who name={c.name} href={`/customers/${c.id}`} />
            </td>
            <td className="whitespace-nowrap">{formatPhone(c.phone)}</td>
            <td>{c.estate}</td>
            <td className="num">{whole(c.orders)}</td>
            <td className="num">{ksh(c.spent)}</td>
            <td>{month(c.joinedAt)}</td>
            <td>
              <Chip tone={c.flag ? 'orange' : 'green'}>{c.flag ?? 'Active'}</Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/customers" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

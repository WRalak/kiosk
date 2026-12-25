import { adminCustomers } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ago, ksh, listQuery, month, search, when, whole, words } from '@/lib/format';
import { Chip, Export, Filters, Head, Pager, Table, Who } from '@/ui/parts';

export const metadata: Metadata = { title: 'Customers' };

export default async function Customers({ searchParams }: PageProps<'/customers'>) {
  const query = listQuery(await searchParams);
  const data = await load(`/customers${search(query)}`, adminCustomers);
  return (
    <>
      <Head title="Customers" note={`${whole(data.total)} accounts`}>
        {query.view === 'never' && <Export report="never_ordered" />}
      </Head>
      <Filters
        path="/customers"
        query={query}
        placeholder="Name or phone"
        views={[
          ['all', 'All'],
          ['active', 'Using the app now'],
          ['new', 'New this week'],
          ['frequent', 'Frequent'],
          ['never', 'Never ordered'],
          ['flagged', 'Flagged'],
        ]}
      />
      <Table
        cols={['Customer', 'Phone', 'Estate', '#Orders', '#Spent', 'Joined', 'Last contact', 'Status']}
        count={data.rows.length}
        empty="No customers match."
      >
        {data.rows.map((c) => (
          <tr key={c.id}>
            <td>
              <Who name={c.name} href={`/customers/${c.id}`} />
            </td>
            <td className="whitespace-nowrap">{c.phone}</td>
            <td>{c.estate}</td>
            <td className="num">{whole(c.orders)}</td>
            <td className="num">{ksh(c.spent)}</td>
            <td className="whitespace-nowrap">
              {query.view === 'never' ? `${ago(c.joinedAt)} ago` : month(c.joinedAt)}
            </td>
            <td className="whitespace-nowrap">
              {c.contacted ? (
                <>
                  {when(c.contacted.at)}
                  <div className="text-xs text-muted">{words(c.contacted.outcome)}</div>
                </>
              ) : (
                '–'
              )}
            </td>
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

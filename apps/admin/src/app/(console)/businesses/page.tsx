import { adminBusinesses } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { categoryLabel, listQuery, OPENING, openingNote, search, tone, whole, words } from '@/lib/format';
import { Chip, Export, Filters, Head, Pager, Table, Who } from '@/ui/parts';

export const metadata: Metadata = { title: 'Businesses' };

export default async function Businesses({ searchParams }: PageProps<'/businesses'>) {
  const query = listQuery(await searchParams);
  const data = await load(`/businesses${search(query)}`, adminBusinesses);
  return (
    <>
      <Head title="Businesses" note={`${whole(data.total)} shown · ${whole(data.active)} active`}>
        <Export report="businesses" />
      </Head>
      <Filters
        path="/businesses"
        query={query}
        views={[
          ['all', 'All'],
          ['open', 'Open now'],
          ['closed', 'Closed now'],
          ['not_answering', 'Open, not answering'],
          ['long_paused', 'Closed for days'],
          ['active', 'Active'],
          ['pending', 'Pending'],
          ['suspended', 'Suspended'],
          ['new', 'New in 30 days'],
          ['selling', 'Sold in 30 days'],
          ['branches', 'Branches'],
          ['restaurants', 'Restaurants'],
          ['groceries', 'Groceries'],
          ['pharmacy', 'Pharmacy'],
        ]}
      />
      <Table
        cols={[
          'Business',
          'Category',
          'Estate',
          '#Rating',
          '#Orders (30 d)',
          '#Commission',
          'Right now',
          'Status',
        ]}
        count={data.rows.length}
        empty="No businesses match."
      >
        {data.rows.map((b) => (
          <tr key={b.id}>
            <td>
              <Who name={b.name} note={b.owner} href={`/businesses/${b.id}`} />
            </td>
            <td>{categoryLabel(b.category)}</td>
            <td>{b.estate}</td>
            <td className="num">{b.rating ?? '–'}</td>
            <td className="num">{whole(b.orders30)}</td>
            <td className="num">{b.commissionPct}%</td>
            <td>
              <Chip tone={OPENING[b.opening.status][1]}>{OPENING[b.opening.status][0]}</Chip>
              <p className="mt-1 text-xs text-muted">{openingNote(b.opening)}</p>
            </td>
            <td>
              <Chip tone={tone(b.status)}>{words(b.status)}</Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/businesses" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

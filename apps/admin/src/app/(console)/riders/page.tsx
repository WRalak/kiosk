import { formatPhone } from '@kiosk/utilities';
import { adminLive, adminRiders } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ksh, listQuery, search, tone, whole, words } from '@/lib/format';
import { Live } from '@/ui/live';
import { Chip, Export, Filters, Head, Pager, Table, Who } from '@/ui/parts';

export const metadata: Metadata = { title: 'Riders' };

export default async function Riders({ searchParams }: PageProps<'/riders'>) {
  const query = listQuery(await searchParams);
  const [data, live] = await Promise.all([
    load(`/riders${search(query)}`, adminRiders),
    load('/live', adminLive),
  ]);
  return (
    <>
      <Head title="Riders" note={`${whole(data.verified)} verified · ${whole(data.online)} online now`}>
        <Export report="riders" />
        <Link className="btn btn-small btn-yellow" href="/riders/applications">
          Rider applications · {data.applications}
        </Link>
      </Head>
      <Live deliveries={live.deliveries} />
      <Filters
        path="/riders"
        query={query}
        placeholder="Name or phone"
        views={[
          ['all', 'All'],
          ['online', 'Online'],
          ['on_delivery', 'On delivery'],
          ['offline', 'Offline'],
          ['documents', 'Documents due'],
          ['cash', 'Holding cash'],
          ['suspended', 'Suspended'],
        ]}
      />
      <Table
        cols={['Rider', 'Vehicle', 'Estate', 'Status', '#Rating', '#Today', '#Cash held', 'Documents']}
        count={data.rows.length}
        empty="No riders match."
      >
        {data.rows.map((r) => (
          <tr key={r.id}>
            <td>
              <Who name={r.name} note={formatPhone(r.phone)} href={`/riders/${r.id}`} />
            </td>
            <td>{[words(r.vehicle), r.plate].filter(Boolean).join(' · ')}</td>
            <td>{r.estate}</td>
            <td>
              <Chip tone={r.suspended ? 'red' : tone(r.status)}>
                {r.suspended ? 'Suspended' : words(r.status)}
              </Chip>
            </td>
            <td className="num">{r.rating ?? '–'}</td>
            <td className="num">{ksh(r.earnedToday)}</td>
            <td className="num">{ksh(r.cashInHand)}</td>
            <td>
              <Chip tone={tone(r.documents)}>{words(r.documents)}</Chip>
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/riders" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

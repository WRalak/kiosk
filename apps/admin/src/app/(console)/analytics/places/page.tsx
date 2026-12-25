import { adminSalesBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh, minutes, share, whole } from '@/lib/format';
import { Days, daysOf } from '@/ui/now';
import { Head, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Geographic performance' };

export default async function Places({ searchParams }: PageProps<'/analytics/places'>) {
  const days = daysOf((await searchParams).days);
  const { places } = await load(`/boards/sales?days=${days}`, adminSalesBoard);
  const top = Math.max(1, ...places.map((p) => p.gmv));
  return (
    <>
      <Head title="Geographic performance" note="By the neighbourhood an order was delivered to">
        <Days path="/analytics/places" days={days} />
      </Head>
      <Table
        cols={[
          'Neighbourhood',
          'Sales',
          '#',
          '#Orders',
          '#Delivered',
          '#Failed',
          '#Customers',
          '#Average time',
        ]}
        count={places.length}
        empty="No orders in this period."
      >
        {places.map((p) => (
          <tr key={p.estate ?? 'pickup'}>
            <td className="font-semibold">{p.estate ?? 'Collected at the shop'}</td>
            <td className="w-1/4 min-w-28">
              <span
                aria-hidden
                className="block h-2.5 rounded-r bg-navy-mid"
                style={{ width: `${(p.gmv / top) * 100}%` }}
              />
            </td>
            <td className="num font-semibold">{ksh(p.gmv)}</td>
            <td className="num">{whole(p.orders)}</td>
            <td className="num">{share(p.delivered, p.orders)}</td>
            <td className="num">{whole(p.failed)}</td>
            <td className="num">{whole(p.customers)}</td>
            <td className="num">{minutes(p.minutes)}</td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-[13px] text-muted">
        Average time is from ordering to the door. Orders for a chosen time are left out of it.
      </p>
    </>
  );
}

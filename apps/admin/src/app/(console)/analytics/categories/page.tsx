import { adminSalesBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { categoryLabel, ksh, share, whole } from '@/lib/format';
import { Days, daysOf } from '@/ui/now';
import { Head, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Category reports' };

export default async function Categories({ searchParams }: PageProps<'/analytics/categories'>) {
  const days = daysOf((await searchParams).days);
  const { byCategory } = await load(`/boards/sales?days=${days}`, adminSalesBoard);
  const all = byCategory.reduce((n, c) => n + c.gmv, 0);
  const most = Math.max(1, ...byCategory.map((c) => c.gmv));
  return (
    <>
      <Head
        title="Category reports"
        note="By the day an order was placed. Sales count the goods in delivered orders."
      >
        <Days path="/analytics/categories" days={days} />
      </Head>
      <Table
        cols={['Category', 'Share of sales', '#Sales', '#Orders', '#Delivered', '#Average basket']}
        count={byCategory.length}
        empty="No orders in this period."
      >
        {[...byCategory]
          .sort((a, b) => b.gmv - a.gmv)
          .map((c) => (
            <tr key={c.category}>
              <td className="font-semibold whitespace-nowrap">{categoryLabel(c.category)}</td>
              <td className="w-1/3">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-3 rounded-r-sm bg-navy-mid"
                    style={{ width: `${(c.gmv / most) * 70}%` }}
                  />
                  {share(c.gmv, all)}
                </span>
              </td>
              <td className="num font-semibold">{ksh(c.gmv)}</td>
              <td className="num">{whole(c.orders)}</td>
              <td className="num">{share(c.delivered, c.orders)}</td>
              <td className="num">{c.delivered ? ksh(Math.round(c.gmv / c.delivered)) : '–'}</td>
            </tr>
          ))}
      </Table>
    </>
  );
}

import { PAYMENT_LABELS } from '@kiosk/shared-types';
import { adminSalesBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { categoryLabel, ksh, shortDay, whole } from '@/lib/format';
import { Bars } from '@/ui/bars';
import { Sales, Tiles } from '@/ui/boards';
import { Compare } from '@/ui/compare';
import { Days, daysOf } from '@/ui/now';
import { Head, Section } from '@/ui/parts';

export const metadata: Metadata = { title: 'Sales' };

export default async function SalesPage({ searchParams }: PageProps<'/analytics/sales'>) {
  const days = daysOf((await searchParams).days);
  const b = await load(`/boards/sales?days=${days}`, adminSalesBoard);
  const sum = (key: 'orders' | 'delivered' | 'gmv') => b.byDay.reduce((n, d) => n + d[key], 0);
  return (
    <>
      <Head title="Sales" note="By the day an order was placed. Sales count the goods in delivered orders.">
        <Days path="/analytics/sales" days={days} />
      </Head>
      <Tiles
        rows={[
          ['Sales', ksh(sum('gmv'))],
          ['Orders', whole(sum('orders'))],
          ['Delivered', whole(sum('delivered'))],
          ['Average basket', sum('delivered') ? ksh(Math.round(sum('gmv') / sum('delivered'))) : '–'],
        ]}
      />
      <Section title="Sales each day">
        <div className="card">
          <Bars money name="Sales" data={b.byDay.map((d) => ({ label: shortDay(d.day), value: d.gmv }))} />
        </div>
      </Section>
      <Section title="Orders each day">
        <div className="card">
          <Compare
            label="Day"
            names={['Placed', 'Delivered']}
            data={b.byDay.map((d) => ({ label: shortDay(d.day), values: [d.orders, d.delivered] }))}
          />
        </div>
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section title="By category">
          <Sales
            first="Category"
            rows={b.byCategory.map((c) => ({ ...c, name: categoryLabel(c.category) }))}
          />
        </Section>
        <Section title="By payment">
          <Sales first="Payment" rows={b.byPayment.map((p) => ({ ...p, name: PAYMENT_LABELS[p.method] }))} />
        </Section>
      </div>
    </>
  );
}

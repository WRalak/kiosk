import { adminCustomerBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { share, shortDay, whole } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Compare } from '@/ui/compare';
import { Days, daysOf } from '@/ui/now';
import { Head, Section } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Customers dashboard' };

export default async function Customers({ searchParams }: PageProps<'/analytics/customers'>) {
  const days = daysOf((await searchParams).days);
  const [me, b] = await Promise.all([whoAmI(), load(`/boards/customers?days=${days}`, adminCustomerBoard)]);
  const may = (s: (typeof me.sections)[number], path: string) => (me.sections.includes(s) ? path : undefined);
  return (
    <>
      <Head title="Customers" note={`Totals only. The last ${days} days include today.`}>
        <Updates />
        <Days path="/analytics/customers" days={days} />
      </Head>
      <Tiles
        rows={[
          ['Total customers', whole(b.total), may('customers', '/customers')],
          ['New registrations', whole(b.joined), undefined, `${whole(b.joinedToday)} today`],
          [
            'Active now',
            whole(b.activeNow),
            may('customers', '/customers?view=active'),
            'Used the app in 30 min',
          ],
          ['Placing orders', whole(b.ordering), undefined, `${whole(b.orderingToday)} today`],
          [
            'Repeat customers',
            share(b.repeat, b.ordering),
            undefined,
            `${whole(b.repeat)} ordered twice or more`,
          ],
          [
            'Retention',
            share(b.kept, b.before),
            undefined,
            `${whole(b.kept)} of ${whole(b.before)} came back`,
          ],
          ['Open complaints', whole(b.complaints), may('support', '/support')],
          [
            'Cancelled orders',
            whole(b.cancelled),
            may('orders', '/orders?view=cancelled'),
            `${share(b.cancelled, b.orders)} of ${whole(b.orders)}`,
          ],
          [
            'Refund requests',
            whole(b.refundsWaiting),
            may('refunds', '/refunds?view=requested'),
            'Waiting now',
          ],
        ]}
      />
      <p className="mb-5 text-[13px] text-muted">
        Retention is the share of customers who ordered in the {days} days before these and ordered again in
        these.
      </p>
      <Section title="Day by day">
        <div className="card">
          <Compare
            label="Day"
            names={['Customers ordering', 'New registrations']}
            data={b.byDay.map((d) => ({ label: shortDay(d.day), values: [d.ordering, d.joined] }))}
          />
        </div>
      </Section>
    </>
  );
}

import { adminNow, adminOrders } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { whole } from '@/lib/format';
import { Problems } from '@/ui/now';
import { OrdersTable } from '@/ui/orders';
import { Head, Section } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Delivery issues' };

export default async function DeliveryIssues() {
  const [now, late, failed, waiting] = await Promise.all([
    load('/now', adminNow),
    load('/orders?view=late', adminOrders),
    load('/orders?view=failed', adminOrders),
    load('/orders?view=unassigned', adminOrders),
  ]);
  const part = (title: string, note: string, view: string, d: typeof late, empty: string) => (
    <Section title={`${title} (${whole(d.total)})`} note={note}>
      <OrdersTable rows={d.rows.slice(0, 15)} empty={empty} />
      {d.total > 15 && (
        <Link className="link mt-2 inline-block" href={`/orders?view=${view}`}>
          See all {whole(d.total)}
        </Link>
      )}
    </Section>
  );
  return (
    <>
      <Head
        title="Delivery issues"
        note="Open an order to call the shop, rider or customer, take a job back, or open a case."
      >
        <Updates />
      </Head>
      <Problems problems={now.problems.filter((p) => ['orders', 'riders', 'zones'].includes(p.section))} />
      {part(
        'Late',
        'Past the hour customers are promised.',
        'late',
        late,
        'Every open order is within its hour.',
      )}
      {part('No rider yet', 'For KIOSK’s riders, and nobody has them.', 'unassigned', waiting, 'None.')}
      {part('Failed', 'A rider couldn’t hand these over.', 'failed', failed, 'No delivery has failed.')}
    </>
  );
}

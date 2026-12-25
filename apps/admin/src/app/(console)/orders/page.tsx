import { adminOrders } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { listQuery, search } from '@/lib/format';
import { OrdersTable } from '@/ui/orders';
import { Export, Filters, Head, Pager } from '@/ui/parts';

export const metadata: Metadata = { title: 'Orders' };

export default async function Orders({ searchParams }: PageProps<'/orders'>) {
  const query = listQuery(await searchParams);
  const data = await load(`/orders${search(query)}`, adminOrders);
  return (
    <>
      <Head title="Orders" note="Every order across KIOSK, newest first">
        <Export report="orders" />
        <Export report="orders" format="xlsx" label="Excel" />
      </Head>
      <Filters
        path="/orders"
        query={query}
        placeholder="Number, customer, recipient or business"
        views={[
          ['all', 'All'],
          ['today', 'Today'],
          ['pending', 'Waiting for the shop'],
          ['progress', 'In progress'],
          ['unpaid', 'Waiting for payment'],
          ['paid', 'Paid'],
          ['accepted', 'Accepted'],
          ['preparing', 'Preparing'],
          ['kitchen', 'Being prepared'],
          ['ready', 'Ready'],
          ['unassigned', 'No rider yet'],
          ['late', 'Late'],
          ['assigned', 'Rider assigned'],
          ['on_the_way', 'On the way'],
          ['delivered', 'Delivered'],
          ['completed', 'Completed'],
          ['cancelled', 'Cancelled'],
          ['failed', 'Failed'],
          ['disputed', 'Disputed'],
          ['problem', 'Problem'],
          ['for_others', 'For someone else'],
          ['gifts', 'Gifts'],
          ['recipient_problem', 'Recipient has a problem'],
          ['below_cost', 'Rider pay over fee'],
        ]}
      />
      <OrdersTable rows={data.rows} />
      <Pager path="/orders" query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

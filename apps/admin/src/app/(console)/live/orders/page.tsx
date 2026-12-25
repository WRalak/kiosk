import { adminOrders } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { listQuery, search, whole } from '@/lib/format';
import { OrdersTable } from '@/ui/orders';
import { Head, Pager } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Active orders' };

export default async function ActiveOrders({ searchParams }: PageProps<'/live/orders'>) {
  const { page } = listQuery(await searchParams);
  const d = await load(`/orders${search({ view: 'progress', page })}`, adminOrders);
  return (
    <>
      <Head title="Active orders" note={`${whole(d.total)} not finished yet, newest first`}>
        <Updates />
      </Head>
      <OrdersTable rows={d.rows} empty="No active orders." />
      <Pager path="/live/orders" query={{ page }} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

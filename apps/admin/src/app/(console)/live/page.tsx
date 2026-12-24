import { adminLive } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Head } from '@/ui/parts';
import { Live } from '@/ui/live';

export const metadata: Metadata = { title: 'Live map' };

export default async function LiveMap() {
  const live = await load('/live', adminLive);
  return (
    <>
      <Head
        title="Live map"
        note={`${live.deliveries.length} on delivery · ${live.free.length} free riders · ${live.waiting.length} orders waiting for a rider`}
      />
      <Live {...live} />
    </>
  );
}

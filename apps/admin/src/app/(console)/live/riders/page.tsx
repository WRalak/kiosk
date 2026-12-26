import { adminLive } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { rightNow } from '@/lib/format';
import { Live } from '@/ui/live';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Live riders map' };

export default async function LiveRiders() {
  const [me, live] = await Promise.all([whoAmI(), load('/live', adminLive)]);
  return (
    <>
      <Head title="Live riders map" note="Riders who are online. Nobody is located while they are offline." />
      <Live live={live} asOf={rightNow()} mayReveal={me.powers.includes('reveal')} height={620} ridersOnly />
    </>
  );
}

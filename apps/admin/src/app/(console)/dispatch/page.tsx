import { adminDispatch } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { count } from '@/lib/format';
import { DispatchTable } from '@/ui/dispatch';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Dispatch' };

export default async function Dispatch() {
  const d = await load('/dispatch', adminDispatch);
  return (
    <>
      <Head
        title="Dispatch"
        note={`${count(d.jobs.length, 'job')} waiting for a rider, ${count(d.free, 'rider')} online and free. To move a job that has a rider, open the order and choose Find another rider.`}
      >
        <Updates />
      </Head>
      <DispatchTable jobs={d.jobs} />
      <p className="mt-3 text-[13px] text-muted">
        Riders nearby are offered every job by themselves. Give one out by hand when nobody takes it.
      </p>
    </>
  );
}

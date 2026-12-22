import type { Metadata } from 'next';
import { listQuery } from '@/lib/format';
import { Applications } from '@/ui/applications';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Rider applications' };

export default async function RiderApplications({ searchParams }: PageProps<'/riders/applications'>) {
  const { view } = listQuery(await searchParams, 'pending');
  return (
    <>
      <Head
        title="Rider applications"
        note="Check documents before anyone rides. Every decision is written to the audit log."
      />
      <Applications role="rider" path="/riders/applications" view={view} />
    </>
  );
}

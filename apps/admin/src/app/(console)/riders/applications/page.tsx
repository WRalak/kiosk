import type { Metadata } from 'next';
import { listQuery } from '@/lib/format';
import { Applications } from '@/ui/applications';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Rider applications' };

export default async function RiderApplications({ searchParams }: PageProps<'/riders/applications'>) {
  return (
    <>
      <Head
        title="Rider applications"
        note="Check who they are, how they travel and their papers before anyone rides. Every decision is recorded."
      >
        <Updates />
      </Head>
      <Applications
        role="rider"
        path="/riders/applications"
        query={listQuery(await searchParams, 'waiting')}
      />
    </>
  );
}

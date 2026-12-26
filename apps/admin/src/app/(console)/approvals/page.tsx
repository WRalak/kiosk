import type { Metadata } from 'next';
import { listQuery } from '@/lib/format';
import { Applications } from '@/ui/applications';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Business applications' };

export default async function Approvals({ searchParams }: PageProps<'/approvals'>) {
  return (
    <>
      <Head
        title="Business applications"
        note="Check who they are, where the shop is and their papers before they can sell. Every decision is recorded."
      >
        <Updates />
      </Head>
      <Applications role="business" path="/approvals" query={listQuery(await searchParams, 'waiting')} />
    </>
  );
}

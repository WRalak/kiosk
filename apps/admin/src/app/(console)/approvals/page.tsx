import type { Metadata } from 'next';
import { listQuery } from '@/lib/format';
import { Applications } from '@/ui/applications';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Business approvals' };

export default async function Approvals({ searchParams }: PageProps<'/approvals'>) {
  const { view } = listQuery(await searchParams, 'pending');
  return (
    <>
      <Head
        title="Business approvals"
        note="Check documents before a business can sell. Every decision is written to the audit log."
      />
      <Applications role="business" path="/approvals" view={view} />
    </>
  );
}

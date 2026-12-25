import type { Metadata } from 'next';
import { Door, ways } from '@/ui/door';
import { LinkForm } from '@/ui/link-form';

export const metadata: Metadata = { title: 'New password', robots: { index: false, follow: false } };

export default async function Reset() {
  const { code } = await ways();
  return (
    <Door title="New password">
      <LinkForm page="reset" asksCode={code} />
    </Door>
  );
}

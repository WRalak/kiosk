import type { Metadata } from 'next';
import { Door, ways } from '@/ui/door';
import { LinkForm } from '@/ui/link-form';

export const metadata: Metadata = { title: 'Join the team', robots: { index: false, follow: false } };

export default async function Join() {
  const { code } = await ways();
  return (
    <Door title="Join the team">
      <LinkForm page="join" asksCode={code} />
    </Door>
  );
}

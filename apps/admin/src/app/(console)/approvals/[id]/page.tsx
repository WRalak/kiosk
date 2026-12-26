import type { Metadata } from 'next';
import { Application } from '@/ui/application';

export const metadata: Metadata = { title: 'Business application' };

export default async function Approval({ params }: PageProps<'/approvals/[id]'>) {
  return <Application id={(await params).id} path="/approvals" />;
}

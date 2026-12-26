import type { Metadata } from 'next';
import { Application } from '@/ui/application';

export const metadata: Metadata = { title: 'Rider application' };

export default async function RiderApplication({ params }: PageProps<'/riders/applications/[id]'>) {
  return <Application id={(await params).id} path="/riders/applications" />;
}

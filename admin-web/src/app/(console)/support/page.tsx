import type { Metadata } from 'next';
import { Tickets } from '@/ui/tickets';

export const metadata: Metadata = { title: 'Support' };

export default async function Support({ searchParams }: PageProps<'/support'>) {
  return (
    <Tickets
      section="support"
      title="Support"
      note="Messages from customers, businesses and riders"
      params={await searchParams}
    />
  );
}

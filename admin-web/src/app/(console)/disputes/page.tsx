import type { Metadata } from 'next';
import { Tickets } from '@/ui/tickets';

export const metadata: Metadata = { title: 'Disputes' };

export default async function Disputes({ searchParams }: PageProps<'/disputes'>) {
  return (
    <Tickets
      section="disputes"
      title="Disputes"
      note="Cases where the customer, business or rider disagree"
      params={await searchParams}
    />
  );
}

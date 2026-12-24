import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { mayLoad } from '@/lib/api';
import { adminTicket } from '@kiosk/validation';
import { TicketPage } from '@/ui/tickets';

export const metadata: Metadata = { title: 'Ticket' };

export default async function Ticket({ params }: PageProps<'/disputes/[id]'>) {
  const { id } = await params;
  // A ticket can become a dispute, and its old address keeps working.
  if (!(await mayLoad(`/disputes/${id}`, adminTicket)) && (await mayLoad(`/support/${id}`, adminTicket)))
    redirect(`/support/${id}`);
  return <TicketPage section="disputes" id={id} />;
}

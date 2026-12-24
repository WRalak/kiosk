import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { mayLoad } from '@/lib/api';
import { adminTicket } from '@kiosk/validation';
import { TicketPage } from '@/ui/tickets';

export const metadata: Metadata = { title: 'Ticket' };

export default async function Ticket({ params }: PageProps<'/support/[id]'>) {
  const { id } = await params;
  // A ticket can become a dispute, and its old address keeps working.
  if (!(await mayLoad(`/support/${id}`, adminTicket)) && (await mayLoad(`/disputes/${id}`, adminTicket)))
    redirect(`/disputes/${id}`);
  return <TicketPage section="support" id={id} />;
}

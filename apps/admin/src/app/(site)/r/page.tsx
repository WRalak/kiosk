import type { Metadata } from 'next';
import { env } from '@/lib/env';
import { Follow } from './follow';

export const metadata: Metadata = {
  title: 'Your delivery',
  robots: { index: false, follow: false },
  // What a chat app shows under the link: nothing about the order.
  description: 'Follow a delivery that someone sent you through KIOSK.',
};

/** The key is after the # in the address, so it never reaches a server's log or another site. */
export default function Delivery() {
  return <Follow support={env().SUPPORT_PHONE} />;
}

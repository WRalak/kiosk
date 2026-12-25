import { adminNow } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Problems } from '@/ui/now';
import { Head } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Operational alerts' };

export default async function Alerts() {
  const { problems } = await load('/now', adminNow);
  return (
    <>
      <Head
        title="Operational alerts"
        note="Worst first, then the longest waiting. Each opens its own record."
      >
        <Updates />
      </Head>
      <Problems problems={problems} />
      <details>
        <summary className="link text-[13px]">What KIOSK watches</summary>
        <ul className="card mt-2 list-disc space-y-1 pl-8 text-[13px]">
          <li>
            Orders a shop hasn’t answered for 15 minutes, and ready orders without a rider for 15 minutes.
          </li>
          <li>Deliveries more than an hour after the order, or after the time the customer chose.</li>
          <li>
            Riders on a delivery who sent no position for 5 minutes, or stayed in one place for 10 away from
            the shop and the customer.
          </li>
          <li>Failed payments on orders still open, and payments without an answer for 5 minutes.</li>
          <li>Refunds waiting for a decision, and payouts that failed or were never confirmed.</li>
          <li>Shops that turn away many orders, and open cases about a business. Neither proves anything.</li>
          <li>Riders who asked for help, and every open incident on System health.</li>
        </ul>
      </details>
    </>
  );
}

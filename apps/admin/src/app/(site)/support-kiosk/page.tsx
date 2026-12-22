import { SUPPORT_PHONE } from '@kiosk/shared';
import type { Metadata } from 'next';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Support' };
const ANSWERS = [
  [
    'Where is my order?',
    'Open it under Orders. Once a rider has it, you can follow them on the map and call them.',
  ],
  [
    'I paid but my order says it’s waiting',
    'We check with Safaricom every few minutes. If it isn’t cleared in 10 minutes, send us the M-Pesa receipt number.',
  ],
  [
    'Something is missing or wrong',
    'Open the order and choose Report a problem. Refunds go to the M-Pesa number that paid.',
  ],
  [
    'I want to sell or ride with KIOSK',
    'Sign in to the app, open Account, and choose Sell on KIOSK or Ride with KIOSK.',
  ],
  [
    'Someone asked for my PIN or code',
    'KIOSK never asks for your M-Pesa PIN or sign-in code. Give the delivery PIN only when you have your order.',
  ],
] as const;

export default function Support() {
  const { SUPPORT_EMAIL } = env();
  return (
    <>
      <h1 className="mb-4 text-3xl">Support</h1>
      <p>
        Write to us from <strong>Account → Support</strong> in the app, so we can see the order you mean. Or
        call{' '}
        <a className="link" href={`tel:${SUPPORT_PHONE.replace(/ /g, '')}`}>
          {SUPPORT_PHONE}
        </a>
        {SUPPORT_EMAIL && (
          <>
            {' '}
            or write to{' '}
            <a className="link" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
          </>
        )}
        .
      </p>
      {ANSWERS.map(([q, a]) => (
        <section key={q}>
          <h2>{q}</h2>
          <p>{a}</p>
        </section>
      ))}
    </>
  );
}

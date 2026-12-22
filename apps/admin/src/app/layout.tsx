import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { env } from '@/lib/env';
import './globals.css';

export const metadata: Metadata = { title: { default: 'KIOSK', template: '%s · KIOSK' } };

export default async function Root({ children }: { children: ReactNode }) {
  // Reading the request keeps every page fresh and lets Next add the security nonce to its scripts.
  await headers();
  const { KIOSK_ENV } = env();
  return (
    <html lang="en">
      <body>
        {KIOSK_ENV !== 'production' && (
          <p className="bg-yellow px-4 py-1.5 text-center text-xs font-bold">
            {KIOSK_ENV.toUpperCase()} · test data · no real payments
          </p>
        )}
        {children}
      </body>
    </html>
  );
}

import type { ReactNode } from 'react';
import { adminWays } from '@kiosk/validation';
import { call } from '@/lib/api';
import { Logo } from './logo';

/** What the pages for people who aren't signed in share. */
export const Door = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="flex min-h-[calc(100vh-2rem)] items-center justify-center bg-navy p-4">
    <div className="w-full max-w-sm rounded-2xl bg-white p-7">
      <div className="mb-6">
        <Logo height={44} />
        <h1 className="mt-3 font-sans text-sm font-normal text-muted">Admin · {title}</h1>
      </div>
      {children}
    </div>
  </main>
);
/** If the API can't say, ask for the code: it decides anyway. */
export const ways = () =>
  call('GET', '/v1/admin/auth/ways', adminWays, undefined, null).catch(() => ({ code: true, email: false }));

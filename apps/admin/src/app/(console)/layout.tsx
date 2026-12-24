import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { whoAmI } from '@/lib/api';
import { roleLabel } from '@/lib/format';
import { InCountry } from '@/ui/country';
import { Nav } from '@/ui/nav';
import { Toasts } from '@/ui/toast';

export const metadata: Metadata = {
  title: { default: 'KIOSK Admin', template: '%s · KIOSK Admin' },
  robots: { index: false, follow: false },
};

export default async function Console({ children }: { children: ReactNode }) {
  const me = await whoAmI();
  return (
    <InCountry me={me}>
      <div className="min-h-screen lg:flex">
        <Nav me={me} role={roleLabel(me.role)} />
        <main className="min-w-0 flex-1 px-4 py-6 lg:px-7">
          <div className="mx-auto max-w-[1240px]">{children}</div>
        </main>
        <Toasts />
      </div>
    </InCountry>
  );
}

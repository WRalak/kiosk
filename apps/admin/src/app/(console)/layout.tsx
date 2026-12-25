import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { whoAmI } from '@/lib/api';
import { env } from '@/lib/env';
import { roleLabel } from '@/lib/format';
import { InCountry } from '@/ui/country';
import { Nav, Tabs, TopBar } from '@/ui/nav';
import { Toasts } from '@/ui/toast';

export const metadata: Metadata = {
  title: { default: 'KIOSK Admin', template: '%s · KIOSK Admin' },
  robots: { index: false, follow: false },
};

export default async function Console({ children }: { children: ReactNode }) {
  const me = await whoAmI();
  return (
    <InCountry me={me} mapsKey={env().GOOGLE_MAPS_BROWSER_KEY}>
      <div className="min-h-screen lg:flex">
        <Nav me={me} />
        <div className="min-w-0 flex-1">
          <TopBar me={me} role={roleLabel(me.role)} />
          <main className="px-4 py-5 lg:px-6">
            <div className="mx-auto max-w-[1400px]">
              <Tabs me={me} />
              {children}
            </div>
          </main>
        </div>
        <Toasts />
      </div>
    </InCountry>
  );
}

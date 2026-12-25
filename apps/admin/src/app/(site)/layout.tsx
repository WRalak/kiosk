import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { env } from '@/lib/env';
import { Logo } from '@/ui/logo';

export const metadata: Metadata = {
  title: { default: 'KIOSK', template: '%s · KIOSK' },
  description: 'Your Neighbourhood. Everything Delivered.',
};
const LINKS = [
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/support', 'Support'],
  ['/delete-account', 'Delete account'],
  ['/photo-credits', 'Photo credits'],
] as const;

export default function Site({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#F8F8F5]">
      <header className="border-b-4 border-orange bg-white">
        <div className="mx-auto max-w-3xl px-5 py-4">
          <a href="/about">
            <Logo height={40} brand="kiosk" />
          </a>
        </div>
      </header>
      <main className="prose-public mx-auto w-full max-w-3xl flex-1 px-5 py-10">{children}</main>
      <footer className="border-t border-line bg-white">
        <nav
          aria-label="KIOSK"
          className="mx-auto flex max-w-3xl flex-wrap gap-x-6 gap-y-2 px-5 py-5 text-sm"
        >
          {LINKS.map(([href, label]) => (
            <a key={href} href={href} className="font-semibold underline-offset-2 hover:underline">
              {label}
            </a>
          ))}
          <span className="text-muted">{env().SUPPORT_PHONE}</span>
        </nav>
      </footer>
    </div>
  );
}

import { SUPPORT_PHONE } from '@kiosk/shared';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { default: 'KIOSK', template: '%s · KIOSK' },
  description: 'Your Neighbourhood. Everything Delivered.',
};
const LINKS = [
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/support', 'Support'],
  ['/delete-account', 'Delete account'],
] as const;

export default function Site({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#F8F8F5]">
      <header className="bg-yellow">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-4">
          <span
            aria-hidden
            className="flex size-10 items-center justify-center rounded-xl bg-ink font-head text-xl font-extrabold text-yellow"
          >
            K
          </span>
          <a href="/about" className="font-head text-xl font-extrabold">
            KIOSK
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
          <span className="text-muted">{SUPPORT_PHONE}</span>
        </nav>
      </footer>
    </div>
  );
}

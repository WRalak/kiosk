import { Eye, KeyRound, ScrollText } from 'lucide-react';
import type { ReactNode } from 'react';
import { adminWays } from '@kiosk/validation';
import { call } from '@/lib/api';
import { Logo } from './logo';

const RULES = [
  [KeyRound, 'Two steps to get in', 'Your password, then a code from your phone.'],
  [Eye, 'You see what your role allows', 'Every page and button is checked on the server, each time.'],
  [ScrollText, 'Everything is recorded', 'Who did what, when and why. Nobody can change or delete it.'],
] as const;

/** What the pages for people who aren't signed in share. */
export const Door = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="grid min-h-[calc(100vh-1.75rem)] bg-navy lg:grid-cols-[1.1fr_1fr]">
    <section className="relative flex flex-col justify-between overflow-hidden px-6 pt-8 pb-6 text-white lg:p-12">
      <Streets />
      <div className="relative">
        <Logo height={52} onDark />
      </div>
      <div className="relative hidden max-w-lg lg:block">
        <p className="font-head text-4xl leading-tight font-extrabold text-balance">
          The control centre for the whole neighbourhood.
        </p>
        <ul className="mt-9 space-y-6">
          {RULES.map(([Icon, name, detail]) => (
            <li key={name} className="flex gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-navy-mid">
                <Icon size={21} className="text-yellow" aria-hidden />
              </span>
              <span>
                <b className="block text-base">{name}</b>
                <span className="text-white/75">{detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="relative hidden text-white/75 lg:block">KIOSK staff only.</p>
    </section>
    <section className="flex items-start justify-center rounded-t-3xl bg-page p-5 pt-9 lg:items-center lg:rounded-none lg:rounded-l-[2rem] lg:p-10">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl">{title}</h1>
        {children}
      </div>
    </section>
  </main>
);
/** A street map, drawn faintly. It shows nothing real. */
const Streets = () => (
  <svg
    aria-hidden
    viewBox="0 0 700 900"
    preserveAspectRatio="xMidYMid slice"
    className="absolute inset-0 size-full"
    fill="none"
  >
    <g stroke="#263b80" strokeWidth="16" opacity=".5">
      <path d="M-20 700C160 660 230 760 420 700S640 560 740 580M480 -20C450 160 560 300 520 480S600 760 580 920" />
      <path d="M-20 250C140 210 300 300 520 260S660 140 740 160M160 -20C190 180 120 380 200 560S150 800 180 920" />
    </g>
  </svg>
);
/** If the API can't say, ask for the code: it decides anyway. */
export const ways = () =>
  call('GET', '/v1/admin/auth/ways', adminWays, undefined, null).catch(() => ({ code: true, email: false }));

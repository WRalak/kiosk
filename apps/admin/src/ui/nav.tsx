'use client';

import type { AdminUser } from '@kiosk/validation';
import {
  Activity,
  BellRing,
  ChartColumn,
  CircleDollarSign,
  FileClock,
  LifeBuoy,
  LogOut,
  Menu,
  Motorbike,
  Package,
  ReceiptText,
  Search,
  Send,
  Server,
  Settings,
  ShieldAlert,
  Store,
  UserCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { signOut } from '@/lib/actions';
import { initials, mayOpen, SURFACES, whereIs } from '@/lib/format';
import { CountrySwitch } from './country';

const ICONS: Record<string, LucideIcon> = {
  Pulse: Activity,
  Accounts: Users,
  Businesses: Store,
  'Riders and delivery': Motorbike,
  Marketplace: Package,
  Orders: ReceiptText,
  Money: CircleDollarSign,
  Support: LifeBuoy,
  'Trust and safety': ShieldAlert,
  Growth: ChartColumn,
  Configuration: Settings,
  Messaging: Send,
  System: Server,
  'Audit and privacy': FileClock,
};
const mine = (me: AdminUser) =>
  SURFACES.flatMap((s) => {
    const tabs = s.tabs.filter((t) => mayOpen(t, me.sections));
    return tabs.length ? [{ ...s, tabs }] : [];
  });

export function Nav({ me }: { me: AdminUser }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const here = whereIs(path)?.surface.name;
  const surfaces = mine(me);
  return (
    <aside className="bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-56 lg:shrink-0 lg:flex-col">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-lg bg-yellow font-head text-base font-extrabold text-ink"
        >
          K
        </span>
        <span className="flex-1 font-head text-base font-extrabold">KIOSK Admin</span>
        <button
          type="button"
          className="p-2 lg:hidden"
          aria-expanded={open}
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>
      <nav
        aria-label="Sections"
        className={`${open ? '' : 'hidden'} flex-1 overflow-y-auto px-2 pb-4 lg:block`}
      >
        {['Now', 'Run', 'Steer'].map((group) => (
          <div key={group} className="mt-2 first:mt-0">
            <p className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-white/65 uppercase">
              {group}
            </p>
            {surfaces
              .filter((s) => s.group === group)
              .map((s) => {
                const Icon = ICONS[s.name]!;
                const on = here === s.name;
                return (
                  <Link
                    key={s.name}
                    href={s.tabs[0]!.path}
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    aria-current={on ? 'page' : undefined}
                    title={`G then ${s.key.toUpperCase()}`}
                    className={`flex min-h-9 items-center gap-3 rounded-lg px-3 text-[13px] font-semibold ${
                      on ? 'bg-white text-navy' : 'hover:bg-white/10'
                    }`}
                  >
                    <Icon size={16} aria-hidden />
                    {s.name}
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>
      <p className="hidden px-5 py-3 text-xs text-white/65 lg:block">
        Press <kbd className="font-semibold">?</kbd> for shortcuts
      </p>
    </aside>
  );
}

/** Search, country, what needs a person, and who is signed in. */
export function TopBar({ me, role }: { me: AdminUser; role: string }) {
  const field = useRef<HTMLInputElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const surfaces = mine(me);
  useEffect(() => {
    let after = 0;
    const press = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) || at.isContentEditable;
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        return field.current?.select();
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === '?') return help.current?.showModal();
      if (e.key === 'g' && Date.now() - after > 1200) return void (after = Date.now());
      if (Date.now() - after <= 1200) {
        after = 0;
        const to = surfaces.find((s) => s.key === e.key);
        if (to) router.push(to.tabs[0]!.path);
        return;
      }
      // Down and up the first link of each row, then Enter opens it.
      if (e.key === 'j' || e.key === 'k') {
        const links = [...document.querySelectorAll<HTMLElement>('main tbody tr')].flatMap(
          (row) => row.querySelector('a') ?? [],
        );
        const now = links.indexOf(document.activeElement as HTMLAnchorElement);
        links[Math.max(0, Math.min(links.length - 1, now + (e.key === 'j' ? 1 : -1)))]?.focus();
      }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [router, surfaces]);
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2 lg:px-6">
      <form action="/search" role="search" className="relative min-w-48 flex-1 sm:max-w-md">
        <Search aria-hidden size={16} className="absolute top-2.5 left-3 text-muted" />
        <input
          ref={field}
          name="q"
          autoComplete="off"
          maxLength={80}
          placeholder="Name, phone, order, receipt or ID"
          aria-label="Search every record"
          aria-keyshortcuts="/ Control+K"
          className="field min-h-9 rounded-lg pr-9 pl-9"
        />
        <kbd
          aria-hidden
          className="absolute top-2 right-2.5 rounded border border-line px-1.5 text-xs text-muted"
        >
          /
        </kbd>
      </form>
      <div className="ml-auto flex items-center gap-1.5">
        <CountrySwitch me={me} />
        <Link
          href="/requests"
          prefetch={false}
          className={`btn btn-small ${me.requests ? 'border-orange bg-orange-tint' : ''}`}
        >
          <UserCheck size={16} aria-hidden />
          <span className="hidden sm:inline">Approvals</span>
          <span className="tabular-nums">{me.requests}</span>
        </Link>
        <Link
          href={me.sections.includes('health') ? '/health' : '/'}
          prefetch={false}
          className={`btn btn-small ${me.alerts ? 'border-red bg-red-tint text-red' : ''}`}
        >
          <BellRing size={16} aria-hidden />
          <span className="hidden sm:inline">Alerts</span>
          <span className="tabular-nums">{me.alerts}</span>
        </Link>
        <Link
          href="/account"
          prefetch={false}
          className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-chip"
        >
          <span
            aria-hidden
            className="flex size-8 items-center justify-center rounded-full bg-yellow text-xs font-bold"
          >
            {initials(me.name)}
          </span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-[13px] font-semibold">{me.name}</span>
            <span className="block text-xs text-muted">{role}</span>
          </span>
        </Link>
        <form action={signOut}>
          <button className="rounded-lg p-2 hover:bg-chip" aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </form>
      </div>
      <dialog
        ref={help}
        aria-label="Keyboard shortcuts"
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl p-6 backdrop:bg-ink/50"
      >
        <h2 className="mb-3 text-lg">Keyboard shortcuts</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          {[
            ['/', 'Search every record'],
            ['J K', 'Down and up a list, then Enter opens'],
            ...surfaces.map((s) => [`G ${s.key.toUpperCase()}`, s.name]),
          ].map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border border-line bg-surface px-1.5 font-semibold">{k}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <form method="dialog" className="mt-4">
          <button className="btn btn-navy w-full">Close</button>
        </form>
      </dialog>
    </div>
  );
}

/** The pages inside the part of the console that is open. */
export function Tabs({ me }: { me: AdminUser }) {
  const path = usePathname();
  const at = whereIs(path);
  const tabs = at?.surface.tabs.filter((t) => mayOpen(t, me.sections)) ?? [];
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={at!.surface.name} className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.path}
          href={t.path}
          prefetch={false}
          aria-current={t.path === at!.tab.path ? 'page' : undefined}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-[13px] font-semibold whitespace-nowrap text-muted hover:text-ink aria-[current]:border-navy aria-[current]:text-navy"
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

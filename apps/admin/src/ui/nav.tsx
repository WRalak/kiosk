'use client';

import type { AdminUser } from '@kiosk/validation';
import {
  BellRing,
  Bike,
  ChartColumn,
  ChevronDown,
  CircleDollarSign,
  CreditCard,
  Download,
  Ellipsis,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquareWarning,
  Radar,
  ReceiptText,
  Scale,
  Search,
  Send,
  Server,
  ClipboardCheck,
  Settings,
  ShieldCheck,
  Store,
  Tags,
  Ticket,
  TriangleAlert,
  Undo2,
  UserCheck,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { signOut } from '@/lib/actions';
import { initials, menuFor, whereIs } from '@/lib/format';
import { Busy } from './busy';
import { CountrySwitch } from './country';
import { Logo } from './logo';

/** The first word that fits. */
const ICONS: [RegExp, LucideIcon][] = [
  [/overview/i, LayoutDashboard],
  [/^live/i, Radar],
  [/issue|alert/i, TriangleAlert],
  [/dispatch/i, Send],
  [/export/i, Download],
  [/report|analytics|performance/i, ChartColumn],
  [/marketplace|business/i, Store],
  [/^orders|transactions/i, ReceiptText],
  [/payout|settlement/i, Landmark],
  [/^payments/i, CreditCard],
  [/finance|commission/i, CircleDollarSign],
  [/refund/i, Undo2],
  [/reconciliation|dispute/i, Scale],
  [/application|admin/i, UserCheck],
  [/verification|audit/i, ShieldCheck],
  [/branch|zone/i, MapPin],
  [/categor/i, Tags],
  [/customer/i, Users],
  [/rider/i, Bike],
  [/support|tickets/i, LifeBuoy],
  [/complaint/i, MessageSquareWarning],
  [/marketing|campaign|announcement/i, Megaphone],
  [/promotion|coupon/i, Ticket],
  [/referral/i, UserPlus],
  [/configuration/i, Settings],
  [/system/i, Server],
];
const iconOf = (name: string) => ICONS.find(([fits]) => fits.test(name))?.[1] ?? Ellipsis;
const usePlace = (me: AdminUser) => {
  const path = usePathname();
  const query = useSearchParams();
  const menu = menuFor(me, me.dashboard);
  return { menu, at: whereIs(menu, path, query) };
};
const LINE = 'flex min-h-9 w-full items-center gap-3 rounded-lg px-3 text-[13px] font-semibold';

export function Nav({ me }: { me: AdminUser }) {
  const { menu, at } = usePlace(me);
  const [open, setOpen] = useState(false);
  /** Groups someone opened or closed by hand. Otherwise the live group and the one being used are open. */
  const [chosen, choose] = useState<Record<string, boolean>>({});
  return (
    <aside className="bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span className="flex-1">
          <Logo height={38} onDark />
        </span>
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
        className={`${open ? '' : 'hidden'} flex-1 space-y-0.5 overflow-y-auto px-2 pb-4 lg:block`}
      >
        {menu.map((g) => {
          const Icon = iconOf(g.name);
          const inside = at?.group.name === g.name;
          const shown =
            chosen[g.name] ?? (inside || g.name === 'Live operations' || (menu.length < 5 && g.key === 'e'));
          const only = g.items.length === 1 ? g.items[0]! : null;
          if (only)
            return (
              <Link
                key={g.name}
                href={only.path}
                prefetch={false}
                onClick={() => setOpen(false)}
                aria-current={inside ? 'page' : undefined}
                className={`${LINE} ${inside ? 'bg-orange text-navy' : 'hover:bg-white/10'}`}
              >
                <Icon size={16} aria-hidden />
                {g.name}
                <Busy />
              </Link>
            );
          return (
            <div key={g.name}>
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => choose({ ...chosen, [g.name]: !shown })}
                className={`${LINE} hover:bg-white/10`}
              >
                <Icon size={16} aria-hidden />
                <span className="flex-1 text-left">{g.name}</span>
                <ChevronDown size={15} aria-hidden className={shown ? 'rotate-180' : ''} />
              </button>
              {shown && (
                <ul className="mb-1.5 ml-5 border-l border-white/20 pl-2">
                  {g.items.map((item) => {
                    const on = inside && at!.item.path === item.path;
                    return (
                      <li key={item.path}>
                        <Link
                          href={item.path}
                          prefetch={false}
                          onClick={() => setOpen(false)}
                          aria-current={on ? 'page' : undefined}
                          className={`flex min-h-8 items-center rounded-lg px-2.5 text-[13px] ${
                            on ? 'bg-orange font-semibold text-navy' : 'text-white/85 hover:bg-white/10'
                          }`}
                        >
                          {item.label}
                          <Busy />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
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
  const menu = menuFor(me, me.dashboard);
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
        const to = menu.find((g) => g.key === e.key);
        if (to) router.push(to.items[0]!.path);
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
  }, [router, menu]);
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
        {(me.applications.business > 0 || me.applications.rider > 0) && (
          <Link
            href={me.applications.business ? '/approvals' : '/riders/applications'}
            prefetch={false}
            aria-label={`${me.applications.business} business and ${me.applications.rider} rider applications to check`}
            className="btn btn-small border-orange bg-orange-tint"
          >
            <ClipboardCheck size={16} aria-hidden />
            <span className="hidden sm:inline">Applications</span>
            <span className="tabular-nums">{me.applications.business + me.applications.rider}</span>
          </Link>
        )}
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
          href="/alerts"
          prefetch={false}
          className={`btn btn-small ${me.alerts ? 'border-red bg-red-tint text-red-dark' : ''}`}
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
            className="flex size-8 items-center justify-center rounded-full bg-navy-mid text-xs font-bold text-white"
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
            ...menu.map((g) => [`G ${g.key.toUpperCase()}`, g.name]),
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

/** The pages behind the line of the menu that is open. */
export function Tabs({ me }: { me: AdminUser }) {
  const { at } = usePlace(me);
  const tabs = at ? [at.item, ...(at.item.more ?? [])] : [];
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={at!.item.label} className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.path}
          href={t.path}
          prefetch={false}
          aria-current={t.path === at!.tab.path ? 'page' : undefined}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-[13px] font-semibold whitespace-nowrap text-muted hover:text-ink aria-[current]:border-orange aria-[current]:text-ink"
        >
          {t.label}
          <Busy />
        </Link>
      ))}
    </nav>
  );
}

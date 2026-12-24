'use client';

import type { AdminSection } from '@kiosk/shared-types';
import {
  BadgeCheck,
  Activity,
  Banknote,
  ChartColumn,
  CircleDollarSign,
  FileText,
  Grid2x2,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Map as MapIcon,
  Megaphone,
  Menu,
  Motorbike,
  Package,
  ReceiptText,
  Scale,
  Settings,
  Store,
  Undo2,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { AdminUser } from '@kiosk/validation';
import { CountrySwitch } from './country';
import { signOut } from '@/lib/actions';
import { GROUPS, initials, SECTIONS } from '@/lib/format';

const ICONS: Record<AdminSection, LucideIcon> = {
  overview: LayoutDashboard,
  orders: ReceiptText,
  zones: MapIcon,
  businesses: Store,
  approvals: BadgeCheck,
  riders: Motorbike,
  customers: Users,
  categories: Grid2x2,
  products: Package,
  promotions: Megaphone,
  finance: CircleDollarSign,
  payouts: Wallet,
  transactions: Banknote,
  refunds: Undo2,
  disputes: Scale,
  support: LifeBuoy,
  compliance: FileText,
  reports: ChartColumn,
  health: Activity,
  settings: Settings,
};

export function Nav({ me, role }: { me: AdminUser; role: string }) {
  const { name, sections } = me;
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (at: string) => (at === '/' ? path === '/' : path === at || path.startsWith(`${at}/`));
  return (
    <aside className="bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col">
      <div className="flex items-center gap-2.5 px-4 py-4">
        <span
          aria-hidden
          className="flex size-9 items-center justify-center rounded-xl bg-yellow font-head text-lg font-extrabold text-ink"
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
        className={`${open ? '' : 'hidden'} flex-1 overflow-y-auto px-2.5 pb-4 lg:block`}
      >
        {GROUPS.map(([group, list]) => {
          const mine = list.filter((s) => sections.includes(s));
          return (
            mine.length > 0 && (
              <div key={group} className="mt-3 first:mt-0">
                <p className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-white/65 uppercase">
                  {group}
                </p>
                {mine.map((s) => {
                  const Icon = ICONS[s];
                  const on = active(SECTIONS[s].path);
                  return (
                    <Link
                      key={s}
                      href={SECTIONS[s].path}
                      prefetch={false}
                      onClick={() => setOpen(false)}
                      aria-current={on ? 'page' : undefined}
                      className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-semibold ${
                        on ? 'bg-white text-navy' : 'hover:bg-white/10'
                      }`}
                    >
                      <Icon size={17} aria-hidden />
                      {SECTIONS[s].label}
                    </Link>
                  );
                })}
              </div>
            )
          );
        })}
      </nav>
      <div className={open ? '' : 'hidden lg:block'}>
        <CountrySwitch me={me} />
      </div>
      <div
        className={`${open ? 'flex' : 'hidden'} m-2.5 items-center gap-2.5 rounded-xl bg-white/10 p-3 lg:flex`}
      >
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-yellow text-xs font-bold text-ink"
        >
          {initials(name)}
        </span>
        <Link href="/account" prefetch={false} className="min-w-0 flex-1 hover:underline">
          <span className="block truncate text-[13px] font-semibold">{name}</span>
          <span className="block truncate text-xs text-white/75">{role}</span>
        </Link>
        <form action={signOut}>
          <button className="p-2" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </form>
      </div>
    </aside>
  );
}

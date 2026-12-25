import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import {
  ADMIN_ACCESS,
  ADMIN_POWER_KEYS,
  ADMIN_ROLES,
  hasPower,
  type AdminRole,
  ADMIN_SECTIONS,
  DASHBOARD_OF,
} from '@kiosk/shared-types';
import { CONFIG } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { ACTIONS, partsOf, resolve, type ActionName } from '@/lib/actions-list';
import { changes } from '@/lib/config';
import { outcome } from '@/lib/outcome';
import { envSchema } from '@/lib/settings';
import { toBody, type FieldSpec } from '@/lib/fields';
import { readFilters } from '@/lib/filters';
import {
  change,
  isoDay,
  ksh,
  listQuery,
  MENU,
  MENUS,
  menuFor,
  mayOpen,
  recordPath,
  search,
  SECTIONS,
  share,
  whereIs,
} from '@/lib/format';
import { fit, freshness, googleZoom, northing, pan, riderState, zoom } from '@/lib/live-map';
import { clientIp, seal, unseal } from '@/lib/seal';

const SECRET = 's'.repeat(40);

describe('session cookie', () => {
  it('opens only with the right secret and unchanged', () => {
    const cookie = seal('token-123', SECRET);
    expect(cookie).not.toContain('token-123');
    expect(unseal(cookie, SECRET)).toBe('token-123');
    expect(unseal(cookie, 'x'.repeat(40))).toBeNull();
    const middle = Math.floor(cookie.length / 2);
    const changed = cookie.slice(0, middle) + (cookie[middle] === 'A' ? 'B' : 'A') + cookie.slice(middle + 1);
    expect(unseal(changed, SECRET)).toBeNull();
    expect(unseal(undefined, SECRET)).toBeNull();
    expect(unseal('nonsense', SECRET)).toBeNull();
  });
  it('is different every time', () => {
    expect(seal('a', SECRET)).not.toBe(seal('a', SECRET));
  });
});

describe('visitor address', () => {
  it('trusts only the addresses our own proxies added', () => {
    expect(clientIp('6.6.6.6, 41.90.1.1', 1)).toBe('41.90.1.1');
    expect(clientIp('6.6.6.6, 41.90.1.1, 10.0.0.1', 2)).toBe('41.90.1.1');
    expect(clientIp('41.90.1.1', 0)).toBeNull();
    expect(clientIp(null, 1)).toBeNull();
    expect(clientIp('not an address', 1)).toBeNull();
  });
});

describe('what the console can ask the API to do', () => {
  it('knows only the listed actions', () => {
    expect(resolve('payouts.approve')?.path).toBe('/payouts/approve');
    expect(resolve('constructor')).toBeNull();
    expect(resolve('../auth/sign-in')).toBeNull();
  });
  it('refuses an id that would change the address', () => {
    expect(resolve('order.cancel', '../payouts/approve')).toBeNull();
    expect(resolve('order.cancel', 'a?b=c')).toBeNull();
    expect(resolve('order.cancel')).toBeNull();
    expect(resolve('order.cancel', '65f0c0c0c0c0c0c0c0c0c0c0')?.path).toBe(
      '/orders/65f0c0c0c0c0c0c0c0c0c0c0/cancel',
    );
  });
  it('has no way to edit or delete the audit log or ledger', () => {
    for (const [method, path] of Object.values(ACTIONS)) {
      expect(method).not.toBe('DELETE');
      expect(path).not.toMatch(/^\/audit/);
      if (path.startsWith('/ledger')) expect(path).toBe('/ledger/:id/reverse');
    }
  });
});

describe('buttons', () => {
  it('each belong to a part of the console, or to nobody in particular', () => {
    for (const name of Object.keys(ACTIONS) as ActionName[])
      for (const part of partsOf(name)) expect(ADMIN_SECTIONS, name).toContain(part);
    expect(partsOf('document.rider')).toEqual(['riders']);
    expect(partsOf('refund.decide')).toEqual(['refunds']);
    expect(partsOf('business.plan')).toEqual(['settings']);
    expect(partsOf('me.password')).toEqual([]);
  });
});

const who = (role: AdminRole) => ({
  sections: ADMIN_ACCESS[role],
  powers: ADMIN_POWER_KEYS.filter((p) => hasPower(role, p)),
});
describe('menu', () => {
  const pagesOf = (groups: ReturnType<typeof menuFor>) =>
    groups.flatMap((g) => g.items).flatMap((i) => [i, ...(i.more ?? [])]);
  const pages = pagesOf(MENU);
  const all = menuFor({ sections: ADMIN_SECTIONS, powers: ADMIN_POWER_KEYS });
  const at = (path: string, query = '') => whereIs(all, path, new URLSearchParams(query));
  it('has the owner’s twelve parts, every address once and every section', () => {
    expect(MENU.map((g) => g.name)).toEqual([
      'Overview',
      'Live operations',
      'Marketplace',
      'Orders',
      'Finance',
      'Support and safety',
      'Marketing',
      'Analytics',
      'Admin management',
      'Configuration',
      'System',
      'Audit and security',
    ]);
    expect(new Set(MENU.map((g) => g.key)).size).toBe(MENU.length);
    expect(new Set(pages.map((t) => t.path)).size).toBe(pages.length);
    for (const section of ADMIN_SECTIONS)
      expect(pages.filter((t) => t.path === SECTIONS[section].path).map((t) => t.section)).toEqual([
        // Everyone has a dashboard, whatever is on it.
        section === 'overview' ? null : section,
      ]);
  });
  it.each([
    [
      'operations',
      'Operations overview',
      'Live deliveries',
      'Orders',
      'Dispatch',
      'Riders',
      'Delivery issues',
    ],
    [
      'finance',
      'Finance overview',
      'Transactions',
      'Payments',
      'Commissions',
      'Merchant settlements',
      'Rider payouts',
      'Refunds',
      'Reconciliation',
    ],
    [
      'verification',
      'Business overview',
      'Applications',
      'Verification',
      'Businesses',
      'Branches',
      'Categories',
      'Business reports',
    ],
    ['support', 'Support overview', 'Customers', 'Tickets', 'Complaints', 'Disputes', 'Refund requests'],
    [
      'rider_ops',
      'Rider overview',
      'Live deliveries',
      'Dispatch',
      'Riders',
      'Delivery issues',
      'Delivery zones',
    ],
    ['marketing', 'Marketing overview', 'Campaigns', 'Promotions', 'Coupons', 'Referrals', 'Announcements'],
    [
      'analyst',
      'Analytics overview',
      'Sales reports',
      'Customer reports',
      'Business reports',
      'Rider reports',
      'Geographic reports',
      'Export reports',
    ],
    ['read_only', 'Overview'],
  ] as const)('gives %s a menu of its own', (role, ...names) => {
    const menu = menuFor(who(role), DASHBOARD_OF[role]);
    expect(menu.map((g) => g.name).filter((n) => !['More', 'What you can see'].includes(n))).toEqual(names);
    expect(new Set(menu.map((g) => g.key)).size).toBe(menu.length);
  });
  it('has a page for every line', () => {
    const root = new URL('../src/app/(console)', import.meta.url).pathname;
    const own = (path: string) => (path === '/' ? '' : path.replace('/prices/delivery', '/prices/[key]'));
    for (const { path } of Object.values(MENUS).flatMap(pagesOf))
      expect(existsSync(`${root}${own(path.split('?')[0]!)}/page.tsx`), path).toBe(true);
  });
  it('shows an analyst only totals', () => {
    const open = pagesOf(menuFor(who('analyst'), 'analytics')).map((t) => t.path);
    expect(open.sort()).toEqual([
      '/',
      '/alerts',
      '/analytics/businesses',
      '/analytics/categories',
      '/analytics/customers',
      '/analytics/places',
      '/analytics/retention',
      '/analytics/riders',
      '/analytics/sales',
      '/growth',
      '/promotions/analytics',
      '/pulse',
      '/reports',
    ]);
  });
  it('never offers a page the role can’t open, and loses none that it can', () => {
    for (const role of ADMIN_ROLES) {
      const shown = pagesOf(menuFor(who(role), DASHBOARD_OF[role]));
      for (const t of shown) expect(mayOpen(t, who(role)), `${role} ${t.path}`).toBe(true);
      const at = shown.map((t) => t.path.split('?')[0]);
      for (const t of pages.filter((p) => p.section && mayOpen(p, who(role))))
        expect(at, `${role} ${t.path}`).toContain(t.path.split('?')[0]);
    }
  });
  it('knows which line an address belongs to', () => {
    expect(at('/finance/ledger')?.tab.label).toBe('Financial ledger');
    expect(at('/finance/ledger', 'account=commission_revenue&page=2')?.tab.label).toBe('Commissions');
    expect(at('/orders', 'view=pending')?.tab.label).toBe('Pending');
    expect(at('/orders', 'view=ready')?.tab.label).toBe('All orders');
    expect(at('/riders/abc')?.tab.path).toBe('/riders');
    expect(at('/finance')).toMatchObject({
      item: { label: 'Financial overview' },
      tab: { path: '/finance' },
    });
    expect(at('/')?.group.name).toBe('Overview');
    expect(at('/requests')?.group.name).toBe('Admin management');
    expect(at('/team/people/abc/edit')?.tab.label).toBe('Administrators');
    expect(at('/account')).toBeNull();
    expect(recordPath('staff', 'abc')).toBe('/team/people/abc');
    expect(recordPath('staff', 'a@b.co')).toBe('/team/invitations?view=every&q=a%40b.co');
    expect(recordPath('order', 'abc')).toBe('/orders/abc');
    expect(recordPath('payout', 'abc')).toBe('/payouts?q=abc');
  });
  it('gives every role the overview', () => {
    for (const role of ADMIN_ROLES) expect(ADMIN_ACCESS[role]).toContain('overview');
  });
});

describe('settings for the console', () => {
  const base = {
    API_URL: 'http://localhost:8787/',
    ADMIN_SESSION_SECRET: SECRET,
    ADMIN_SERVICE_TOKEN: 't'.repeat(40),
  };
  it('works locally with the basics', () => {
    expect(envSchema.parse({ ...base, KIOSK_ENV: 'development' }).API_URL).toBe('http://localhost:8787');
  });
  it('needs a host and a secure live address in production', () => {
    expect(envSchema.safeParse({ ...base, KIOSK_ENV: 'production' }).success).toBe(false);
    expect(
      envSchema.safeParse({
        ...base,
        KIOSK_ENV: 'production',
        ADMIN_HOST: 'admin.example.com',
        SUPPORT_PHONE: '0712 345 678',
        LIVE_URL: 'https://api.example.com',
      }).success,
    ).toBe(true);
  });
  it('lists every setting in its example file', () => {
    const file = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));
    expect(Object.keys(file).sort()).toEqual(Object.keys(envSchema.shape).sort());
  });
  it('refuses the placeholder support number in production', () => {
    const result = envSchema.safeParse({
      ...base,
      KIOSK_ENV: 'production',
      ADMIN_HOST: 'admin.example.com',
      LIVE_URL: 'https://api.example.com',
      SUPPORT_PHONE: '',
    });
    expect(result.error?.issues.map((i) => i.path[0])).toEqual(['SUPPORT_PHONE']);
  });
  it('refuses short secrets', () => {
    expect(
      envSchema.safeParse({ ...base, KIOSK_ENV: 'development', ADMIN_SESSION_SECRET: 'short' }).success,
    ).toBe(false);
  });
});

describe('what a dialog says when it is done', () => {
  it('never calls a change that is waiting for a second person done', () => {
    expect(outcome({ ok: true, waiting: 'x' }, 'Refund approved')).toMatch(/Nothing has changed yet/);
    expect(outcome({ ok: true }, 'Refund approved')).toBe('Refund approved');
    expect(outcome({ ok: true, detail: 'Nothing was due.' })).toBe('Nothing was due.');
  });
});

describe('dialog fields', () => {
  const fields: FieldSpec[] = [
    { name: 'type', label: '', type: 'select' },
    { name: 'value', label: '', type: 'number', when: { name: 'type', is: ['percent'] } },
    { name: 'max', label: '', type: 'number', empty: 'null' },
    { name: 'note', label: '', empty: 'omit' },
    { name: 'at', label: '', type: 'datetime' },
  ];
  it('sends numbers as numbers and times as Kenyan time', () => {
    expect(
      toBody(fields, { type: 'percent', value: '1,250', max: '', note: '', at: '2026-12-01T09:00' }),
    ).toEqual({
      body: { type: 'percent', value: 1250, max: null, at: '2026-12-01T06:00:00.000Z' },
      missing: [],
    });
  });
  it('skips hidden fields and names missing ones', () => {
    const { body, missing } = toBody(fields, { type: 'free', value: 'abc', max: 'abc', note: 'x', at: '' });
    expect(body).not.toHaveProperty('value');
    expect(missing).toEqual(['max', 'at']);
  });
});

describe('periods and filters', () => {
  const now = new Date('2026-12-22T22:30:00Z');
  it('uses Kenyan days, last day included', () => {
    expect(isoDay(now)).toBe('2026-12-23');
    const f = readFilters({}, now);
    expect([f.from, f.to]).toEqual(['2026-11-24', '2026-12-23']);
    expect(f.filters.from).toBe('2026-11-23T21:00:00.000Z');
    expect(f.filters.to).toBe('2026-12-23T21:00:00.000Z');
  });
  it('drops filters it doesn’t know', () => {
    expect(readFilters({ category: '../orders' }, now)).toMatchObject({ invalid: true });
    expect(readFilters({ category: 'bakery' }, now).query).toContain('category=bakery');
  });
  it('cleans list addresses', () => {
    expect(listQuery({ page: '-4', view: 'a b', q: 'x'.repeat(200) })).toEqual({
      q: 'x'.repeat(80),
      view: 'all',
      page: 1,
    });
    expect(search({ q: '', page: 2, view: null })).toBe('?page=2');
  });
});

describe('figures', () => {
  it('never invents a comparison', () => {
    expect(change(500, 0)).toBeNull();
    expect(change(150, 100)).toBe('+50%');
    expect(change(50, 100)).toBe('−50%');
    expect(share(5, 0)).toBe('–');
  });
  it('shows a loss as a loss', () => expect(ksh(-90)).toMatch(/^−KSh/));
});

describe('settings history', () => {
  it('says what changed in words', () => {
    const before = CONFIG.serviceFee.parse({});
    const after = structuredClone(before);
    after.bands[1]!.fee = 25;
    after.waived = true;
    expect(changes(before, after)).toEqual([
      'Bands › 2 › Fee: 15 → 25',
      'Waive the fee for everyone: off → on',
    ]);
    expect(changes(before, before)).toEqual([]);
  });
});

describe('live map', () => {
  const now = Date.parse('2026-12-24T09:00:00Z');
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  it('never shows an old position as current, and drops it after five minutes', () => {
    expect(freshness(ago(20), now)).toBe('now');
    expect(freshness(ago(90), now)).toBe('old');
    expect(freshness(ago(301), now)).toBe('gone');
    expect(freshness(null, now)).toBe('gone');
  });
  it('tells collecting, delivering and late apart', () => {
    const d = (stage: string, dueAt: string) =>
      ({ dueAt, tracking: { stage } }) as Parameters<typeof riderState>[0];
    expect(riderState(d('to_pickup', ago(-600)), now)).toBe('collecting');
    expect(riderState(d('on_the_way', ago(-600)), now)).toBe('delivering');
    expect(riderState(d('on_the_way', ago(60)), now)).toBe('delayed');
  });
  it('fits everything, and moves the way it is dragged', () => {
    const points = [
      [39.6, -4.1],
      [39.8, -3.9],
    ] as const;
    const v = fit(points, 1000, 500);
    for (const [lng, lat] of points) {
      expect(Math.abs(lng - v.lng) * v.scale).toBeLessThan(500);
      expect(Math.abs(northing(lat) - northing(v.lat)) * v.scale).toBeLessThan(250);
    }
    expect(fit([[39.7, -4]], 1000, 500).scale).toBeLessThan(100_000);
    expect(pan(v, 100, 0).lng).toBeLessThan(v.lng);
    expect(pan(v, 0, 100).lat).toBeGreaterThan(v.lat);
    expect(zoom(zoom(v, 2), 0.5).scale).toBeCloseTo(v.scale);
  });

  it('stands markers where Google draws the same place', () => {
    // At zoom 0 Google draws the world 256 wide, and a latitude by the usual web projection.
    const google = (lat: number) => 128 - (256 / 360) * northing(lat);
    expect(googleZoom(256 / 360)).toBeCloseTo(0);
    expect(googleZoom((256 / 360) * 2 ** 12)).toBeCloseTo(12);
    expect(google(85.05112878)).toBeCloseTo(0, 4);
    expect(google(-85.05112878)).toBeCloseTo(256, 4);
    const v = { lng: 39.7, lat: -4, scale: 5000 };
    expect(pan(pan(v, 40, 90), -40, -90).lat).toBeCloseTo(-4, 9);
  });
});

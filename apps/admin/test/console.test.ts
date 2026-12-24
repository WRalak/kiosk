import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { ADMIN_ACCESS, ADMIN_ROLES, ADMIN_SECTIONS } from '@kiosk/shared-types';
import { CONFIG } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { ACTIONS, resolve } from '@/lib/actions-list';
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
  mayOpen,
  recordPath,
  search,
  SECTIONS,
  share,
  SURFACES,
  whereIs,
} from '@/lib/format';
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

describe('menu', () => {
  const tabs = SURFACES.flatMap((s) => s.tabs);
  it('has fourteen parts and every section once', () => {
    expect(SURFACES).toHaveLength(14);
    expect(new Set(SURFACES.map((s) => s.key)).size).toBe(14);
    for (const section of ADMIN_SECTIONS)
      expect(tabs.filter((t) => t.path === SECTIONS[section].path).map((t) => t.section)).toEqual([section]);
    expect(new Set(tabs.map((t) => t.path)).size).toBe(tabs.length);
    expect(new Set(Object.values(SECTIONS).map((s) => s.path)).size).toBe(ADMIN_SECTIONS.length);
  });
  it('has a page for every tab', () => {
    const root = new URL('../src/app/(console)', import.meta.url).pathname;
    for (const { path } of tabs)
      expect(existsSync(`${root}${path === '/' ? '' : path}/page.tsx`), path).toBe(true);
  });
  it('shows an analyst only totals', () => {
    const open = tabs.filter((t) => mayOpen(t, ADMIN_ACCESS.analyst)).map((t) => t.path);
    expect(open.sort()).toEqual(['/', '/growth', '/reports', '/search']);
  });
  it('knows which part an address belongs to', () => {
    expect(whereIs('/finance/ledger')?.tab.label).toBe('Ledger');
    expect(whereIs('/riders/abc')?.tab.path).toBe('/riders');
    expect(whereIs('/')?.surface.name).toBe('Pulse');
    expect(whereIs('/requests')).toBeNull();
    expect(recordPath('order', 'abc')).toBe('/orders/abc');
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
    expect(readFilters({ category: 'weapons' }, now)).toMatchObject({ invalid: true });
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

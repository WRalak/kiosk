import { here } from '@kiosk/shared-types';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api } from '../src';
import { marketNow, zoneAt } from '../src/market';
import { settleCountry, useSettings } from '../src/settings';

afterEach(() => {
  vi.unstubAllGlobals();
  useSettings.getState().set({ country: 'KE' });
});

it('takes the country from the number someone signs in with, and says so on every request', async () => {
  settleCountry('256712345678');
  expect(here().code).toBe('UG');
  let sent: Record<string, string> = {};
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent = init.headers as Record<string, string>;
    return new Response('{"ok":true}');
  });
  await api('GET', '/v1/x', z.object({ ok: z.boolean() }));
  expect(sent['X-Country']).toBe('UG');
});

it('leaves the country alone for a number it doesn’t know', () => {
  settleCountry('4470000000');
  expect(here().code).toBe('KE');
});

it('knows the launch neighbourhoods before the first answer', () => {
  expect(marketNow().zones.length).toBeGreaterThan(5);
  expect(zoneAt('Nyali')).toMatchObject({ city: 'Mombasa' });
  expect(zoneAt('Atlantis')).toBeUndefined();
});

import { worthSaving } from '@kiosk/api-client/saved';
import { workPage } from '@kiosk/authentication/work';
import { FAIL_REASONS } from '@kiosk/shared-types';
import { shared } from '@kiosk/ui/words';
import { checkApp } from '@kiosk/utilities/testing/app';
import type { Me } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { words } from '@/words';

checkApp(`${import.meta.dirname}/..`, 'rider', {
  has: ['/apply', '/status', '/home', '/jobs', '/job/[id]', '/proof/[id]', '/failed/[id]', '/history'].concat(
    ['/earnings', '/cash', '/account', '/support', '/problems', '/problems/[id]', '/report', '/appeal'],
  ),
  hasNot: ['/basket', '/checkout', '/store/[id]', '/products', '/inventory', '/sales', '/staff', '/orders'],
  plugins: ['expo-location', 'expo-image-picker'],
  notPlugins: [],
});

describe('who gets in', () => {
  const me = (...roles: object[]) => ({ roles }) as unknown as Me;
  it('only someone KIOSK has approved for this app', () => {
    expect(workPage(me({ role: 'rider', status: 'approved' }))).toBe('/home');
    expect(workPage(me({ role: 'rider', status: 'pending' }))).toBe('/status');
    expect(workPage(me({ role: 'rider', status: 'rejected' }))).toBe('/status');
  });
  it('sends everyone else to register, also when approved for another app', () => {
    expect(workPage(me())).toBe('/apply');
    expect(workPage(me({ role: 'business', status: 'approved' }))).toBe('/apply');
  });
});

it('keeps for a lost connection only the delivery in the rider’s hands', () => {
  const state = (data: unknown) => ({ status: 'success', data }) as never;
  const keep = (queryKey: string[], data: unknown) => worthSaving({ queryKey, state: state(data) });
  expect(keep(['jobs', 'j1'], { status: 'picked_up' })).toBe(true);
  expect(keep(['jobs', 'j1'], { status: 'delivered' })).toBe(false);
  expect(keep(['jobs'], { offers: [{}], active: null })).toBe(false);
  expect(keep(['earnings'], {})).toBe(false);
});

it('has words for every reason a delivery can fail', () => {
  expect(FAIL_REASONS.map((r) => `failed.${r.key}`).filter((k) => !(k in words) && !(k in shared))).toEqual(
    [],
  );
});

import { workPage } from '@kiosk/authentication/work';
import { PAYMENT_STATUSES, STOCK_REASONS } from '@kiosk/shared-types';
import { shared } from '@kiosk/ui/words';
import { checkApp } from '@kiosk/utilities/testing/app';
import type { Me } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { words } from '@/words';

checkApp(`${import.meta.dirname}/..`, 'business', {
  has: [
    '/apply',
    '/status',
    '/home',
    '/orders',
    '/order/[id]',
    '/products',
    '/product/[id]',
    '/inventory',
  ].concat([
    '/promotions',
    '/sales',
    '/payout/[id]',
    '/staff',
    '/profile',
    '/account',
    '/support',
    '/problems',
    '/problems/[id]',
    '/report',
    '/appeal',
  ]),
  hasNot: ['/basket', '/checkout', '/store/[id]', '/track/[id]', '/jobs', '/earnings', '/favourites'],
  plugins: ['expo-location', 'expo-image-picker', 'expo-document-picker'],
  notPlugins: [],
});

describe('who gets in', () => {
  const me = (...roles: object[]) => ({ roles }) as unknown as Me;
  it('only someone KIOSK has approved for this app', () => {
    expect(workPage(me({ role: 'business', status: 'approved' }))).toBe('/home');
    expect(workPage(me({ role: 'business', status: 'pending' }))).toBe('/status');
    expect(workPage(me({ role: 'business', status: 'rejected' }))).toBe('/status');
  });
  it('sends everyone else to register, also when approved for another app', () => {
    expect(workPage(me())).toBe('/apply');
    expect(workPage(me({ role: 'rider', status: 'approved' }))).toBe('/apply');
  });
});

it('has words for every value the server can send', () => {
  const keys = [
    ...PAYMENT_STATUSES.map((s) => `paid.status.${s}`),
    ...[...STOCK_REASONS, 'order'].map((s) => `stock.${s}`),
  ];
  expect(keys.filter((k) => !(k in words) && !(k in shared))).toEqual([]);
});

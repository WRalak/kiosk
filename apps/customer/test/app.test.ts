import { FAIL_REASON_KEYS, FAIL_REASONS } from '@kiosk/shared-types';
import { checkApp } from '@kiosk/utilities/testing/app';
import { expect, it } from 'vitest';
import { shared } from '@kiosk/ui/words';
import { words } from '@/words';

checkApp(`${import.meta.dirname}/..`, 'customer', {
  has: ['/home', '/explore', '/store/[id]', '/product/[id]', '/basket', '/checkout', '/pay/[id]'].concat([
    '/track/[id]',
    '/orders',
    '/favourites',
    '/rewards',
    '/addresses',
    '/people',
    '/people/[id]',
    '/change/[id]',
    '/account',
    '/support',
    '/problems',
    '/problems/[id]',
    '/report',
    '/appeal',
  ]),
  hasNot: ['/apply', '/jobs', '/inventory', '/sales', '/staff', '/earnings'],
  plugins: ['expo-location', 'expo-image-picker'],
  notPlugins: ['expo-document-picker'],
});

it('has words for every value the server can send', () => {
  const keys = [
    ...['requested', 'approved', 'declined', 'paid'].map((s) => `refund.${s}`),
    ...['referral', 'loyalty', 'order', 'returned', 'goodwill'].map((s) => `rewards.kind.${s}`),
    ...['earned', 'redeemed', 'expired', 'refunded'].map((s) => `rewards.kind.${s}`),
  ];
  expect(keys.filter((k) => !(k in words) && !(k in shared))).toEqual([]);
  expect(FAIL_REASON_KEYS.length).toBe(FAIL_REASONS.length);
});

import { expect, it } from 'vitest';
import { pushTarget } from '../src/push-target';

it('opens a page of this app from a notification', () => {
  expect(pushTarget('customer', '/customer/track/6b2c201f0f81301270a597c3')).toBe(
    '/track/6b2c201f0f81301270a597c3',
  );
  expect(pushTarget('business', '/business/order/6b2c201f0f81301270a597c3')).toBe(
    '/order/6b2c201f0f81301270a597c3',
  );
  expect(pushTarget('rider', '/rider')).toBe('/home');
  expect(pushTarget('rider', '/privacy')).toBe('/privacy');
});

it('opens nothing for another app, another site or an address with extras', () => {
  for (const bad of [
    'https://example.com/customer',
    '//example.com',
    '/admin',
    '/rider/job/6b2c201f0f81301270a597c3',
    '/auth/otp?phone=1',
    '/customer/pay/1?phone=0712345678',
    '/customer/../delete',
    '/customerx',
    'kiosk-customer://customer',
    7,
    null,
    undefined,
  ])
    expect(pushTarget('customer', bad)).toBeNull();
});

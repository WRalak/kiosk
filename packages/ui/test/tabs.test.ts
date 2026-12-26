import { expect, it } from 'vitest';
import { badgeText, labelScale } from '../src/tab-size';

it('keeps the number on a badge to two signs', () => {
  expect([1, 9, 10, 240].map(badgeText)).toEqual(['1', '9', '9+', '9+']);
});

it('lets the words under the icons grow only as far as the longest one fits', () => {
  const rider = ['Home', 'Deliveries', 'Earnings', 'History', 'Account'];
  // The smallest phone gives a little; a tablet has plenty of room, up to the limit.
  expect(labelScale(320 / 5, rider)).toBe(0.9);
  expect(labelScale(412 / 5, rider)).toBeGreaterThan(1);
  expect(labelScale(560 / 5, ['Home', 'More'])).toBe(1.5);
  for (const width of [360, 412, 480])
    expect(10 * 12 * 0.6 * labelScale(width / 5, rider)).toBeLessThanOrEqual(width / 5 - 4 + 0.001);
});

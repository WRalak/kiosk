import { describe, expect, it } from 'vitest';
import { clock, dayName, slotsIn } from '../src/time';

describe('time', () => {
  const now = Date.parse('2026-12-22T21:30:00Z'); // 00:30 on the 23rd in Kenya
  it('uses Kenyan time on any phone', () => {
    expect(clock(now)).toBe('00:30');
    expect(dayName('2026-12-22T20:59:00Z', now)).toBe('Yesterday');
    expect(dayName('2026-12-23T21:00:00Z', now)).toBe('Tomorrow');
    expect(dayName('2026-12-26T09:00:00Z', now)).toBe('Sat 26 Dec');
  });
  it('offers only times the shop is open and that leave time to prepare', () => {
    const at = (time: string, day = '23') => new Date(`2026-12-${day}T${time}:00+03:00`).toISOString();
    const morning = { from: at('00:30'), to: at('02:00'), offset: 180 };
    const day = { from: at('07:00'), to: at('09:00'), offset: 180 };
    expect(slotsIn([morning, day], null, now).map((s) => s.time)).toEqual([
      '01:30',
      '07:00',
      '07:30',
      '08:00',
      '08:30',
    ]);
    expect(slotsIn([day], { from: '08:00', to: '18:00' }, now).map((s) => s.time)).toEqual([
      '08:00',
      '08:30',
    ]);
    expect(slotsIn([{ ...day, to: day.from }], null, now)).toEqual([]);
    // Two hours behind, 07:00 here is 05:00 at the shop.
    expect(slotsIn([{ ...day, offset: 60 }], null, now)[0]).toMatchObject({ time: '05:00', day: 'Tomorrow' });
  });
});

it('gives the year of a day about a year away', () => {
  const now = Date.parse('2026-12-24T09:00:00Z');
  expect(dayName('2027-12-24T09:00:00Z', now)).toBe('Fri 24 Dec 2027');
  expect(dayName('2027-01-02T09:00:00Z', now)).toBe('Sat 2 Jan');
});

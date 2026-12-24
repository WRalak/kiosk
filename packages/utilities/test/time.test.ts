import { describe, expect, it } from 'vitest';
import { clock, dayName, slotDays, slots } from '../src/time';

describe('time', () => {
  const now = Date.parse('2026-12-22T21:30:00Z'); // 00:30 on the 23rd in Kenya
  it('uses Kenyan time on any phone', () => {
    expect(clock(now)).toBe('00:30');
    expect(dayName('2026-12-22T20:59:00Z', now)).toBe('Yesterday');
    expect(dayName('2026-12-23T21:00:00Z', now)).toBe('Tomorrow');
    expect(dayName('2026-12-26T09:00:00Z', now)).toBe('Sat 26 Dec');
  });
  it('offers only times the business is open and that leave time to prepare', () => {
    expect(slots(0, '07:00', '09:00', now).map(clock)).toEqual(['07:00', '07:30', '08:00', '08:30']);
    const late = slots(0, '18:00', '02:00', now).map(clock);
    expect(late[0]).toBe('01:30');
    expect(late.at(-1)).toBe('23:30');
    const evening = Date.parse('2026-12-22T18:00:00Z');
    expect(slotDays('07:00', '21:00', evening)[0]).toBe(1);
  });
});

it('gives the year of a day about a year away', () => {
  const now = Date.parse('2026-12-24T09:00:00Z');
  expect(dayName('2027-12-24T09:00:00Z', now)).toBe('Fri 24 Dec 2027');
  expect(dayName('2027-01-02T09:00:00Z', now)).toBe('Sat 2 Jan');
});

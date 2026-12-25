import { afterEach, describe, expect, it } from 'vitest';
import { formatMoney, formatPhone, fromLocal, localTime, moneyText, parseMoney } from '../src';
import {
  ADMIN_ACCESS,
  ADMIN_SECTIONS,
  CATEGORIES,
  HOME_COUNTRY,
  setHere,
  STAFF_ACCESS,
} from '@kiosk/shared-types';
import { normalisePhone, phoneInput } from '@kiosk/validation';

describe('Kenyan phone numbers', () => {
  it.each(['0712345678', '0712 345 678', '+254712345678', '254 712-345-678', '712345678'])(
    'normalises %s',
    (input) => expect(normalisePhone(input)).toBe('254712345678'),
  );
  it('accepts 01XX numbers', () => expect(normalisePhone('0110 123 456')).toBe('254110123456'));
  it.each(['', '0812345678', '071234567', '07123456789', '+255712345678', '+0712345678', 'abc'])(
    'refuses "%s"',
    (input) => {
      expect(normalisePhone(input)).toBeNull();
      expect(phoneInput.safeParse(input).success).toBe(false);
    },
  );
  it('formats for display', () => expect(formatPhone('254712345678')).toBe('0712 345 678'));
});

describe('money', () => {
  it('formats whole shillings', () => {
    expect(formatMoney(0)).toBe('KSh 0');
    expect(formatMoney(950)).toBe('KSh 950');
    expect(formatMoney(1240)).toBe('KSh 1,240');
    expect(formatMoney(1234567)).toBe('KSh 1,234,567');
    expect(formatMoney(-6916)).toBe('− KSh 6,916');
  });
  it('refuses fractions', () => expect(() => formatMoney(1.5)).toThrow(RangeError));
});

describe('access tables', () => {
  it('matches the brief', () => {
    expect(CATEGORIES).toHaveLength(20);
    expect(ADMIN_SECTIONS).toHaveLength(27);
    expect(Object.fromEntries(Object.entries(ADMIN_ACCESS).map(([r, s]) => [r, s.length]))).toEqual({
      super_admin: 27,
      operations: 17,
      finance: 8,
      support: 8,
      verification: 4,
      rider_ops: 7,
      marketing: 5,
      analyst: 3,
      read_only: 8,
    });
    expect(STAFF_ACCESS.manager).not.toContain('staff');
    expect(STAFF_ACCESS.cashier).toEqual(['orders', 'sales']);
    expect(STAFF_ACCESS.order_manager).toEqual(['orders']);
    expect(STAFF_ACCESS.inventory_manager).toEqual(['products', 'inventory']);
  });
});

describe('another country', () => {
  afterEach(() => setHere(() => HOME_COUNTRY));

  it('reads what someone typed, and never guesses', () => {
    expect(parseMoney('1,240')).toBe(1240);
    for (const bad of ['', '12.50', '-5', '1e3', 'abc', '99999999999999999999'])
      expect(parseMoney(bad)).toBeNull();
    expect(moneyText(1240)).toBe('1240');
    setHere(() => 'GH');
    expect([parseMoney('12'), parseMoney('12.4'), parseMoney('12.40')]).toEqual([1200, 1240, 1240]);
    expect(parseMoney('12.405')).toBeNull();
    expect(moneyText(1240)).toBe('12.40');
    expect(formatMoney(1240)).toBe('GH₵ 12.40');
  });
  it('uses the clock there', () => {
    expect(fromLocal('2027-01-05', '09:00').toISOString()).toBe('2027-01-05T06:00:00.000Z');
    setHere(() => 'NG');
    expect(fromLocal('2027-01-05', '09:00').toISOString()).toBe('2027-01-05T08:00:00.000Z');
    expect(localTime('2027-01-05T08:00:00Z').getUTCHours()).toBe(9);
  });
});

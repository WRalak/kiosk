import { describe, expect, it } from 'vitest';
import { formatKsh, formatPhone } from '../src';
import { ADMIN_ACCESS, ADMIN_SECTIONS, CATEGORIES, STAFF_ACCESS } from '@kiosk/shared-types';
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
    expect(formatKsh(0)).toBe('KSh 0');
    expect(formatKsh(950)).toBe('KSh 950');
    expect(formatKsh(1240)).toBe('KSh 1,240');
    expect(formatKsh(1234567)).toBe('KSh 1,234,567');
    expect(formatKsh(-6916)).toBe('− KSh 6,916');
  });
  it('refuses fractions', () => expect(() => formatKsh(1.5)).toThrow(RangeError));
});

describe('access tables', () => {
  it('matches the brief', () => {
    expect(CATEGORIES).toHaveLength(14);
    expect(ADMIN_SECTIONS).toHaveLength(20);
    expect(Object.fromEntries(Object.entries(ADMIN_ACCESS).map(([r, s]) => [r, s.length]))).toEqual({
      super_admin: 20,
      operations: 14,
      finance: 8,
      support: 6,
      verification: 4,
      rider_ops: 6,
    });
    expect(STAFF_ACCESS.manager).not.toContain('staff');
    expect(STAFF_ACCESS.cashier).toEqual(['orders', 'sales']);
    expect(STAFF_ACCESS.order_manager).toEqual(['orders']);
    expect(STAFF_ACCESS.inventory_manager).toEqual(['products', 'inventory']);
  });
});

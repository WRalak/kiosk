import { here } from '@kiosk/shared-types';

/**
 * Normalises a mobile number of the country we're in to its full form, such as 254712345678, or returns null.
 * In Kenya: 07XX, 01XX, +254 and 254, plus the bare nine digits typed after a fixed +254.
 */
export function normalisePhone(input: string): string | null {
  const { prefix, mobile } = here().phone;
  const compact = input.replace(/[\s().-]/g, '').replace(/^\+/, '');
  const whole = compact.startsWith(prefix) && compact.slice(prefix.length);
  if (whole && mobile.test(whole)) return prefix + whole;
  const local = compact.replace(/^0/, '');
  return !input.trim().startsWith('+') && mobile.test(local) ? prefix + local : null;
}

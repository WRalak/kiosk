import type { Deps } from '../app';
import { tooMany } from '../http/errors';
import { SignInEvent } from '../models/identity';
import { audit } from './audit';
import { count } from './rate-limit';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A device that has signed in stays familiar this long. Everything else is only needed for a week. */
const KEEP = { verified: 90 * DAY, sent: 7 * DAY, wrong_code: 7 * DAY, refused: 7 * DAY };

/** Kept high: Kenyan networks put many real people behind one address. */
export const IP_CODES_PER_HOUR = 100;
export const IP_CHECKS_PER_HOUR = 300;
/** Past the address limit, real people still use most of the codes they ask for. */
const REAL_CROWD = 0.3;
/** A shared phone in a shop or a family signs in a few numbers, not dozens. */
export const NUMBERS_PER_DEVICE = 10;
export const WRONG_PER_DEVICE = 25;
export const WRONG_PER_PHONE = 30;

export interface Caller {
  phone: string;
  ip: string;
  device?: string | undefined;
}
type Kind = keyof typeof KEEP;

const hashes = ({ vault }: Deps, who: Caller) => ({
  phoneHash: vault.hash('sign-in', `phone:${who.phone}`),
  ipHash: vault.hash('sign-in', `ip:${who.ip}`),
  ...(who.device && { deviceHash: vault.hash('sign-in', `device:${who.device}`) }),
});
/** How a number appears in the sign-in history, to find which account it was. */
export const markOf = (deps: Deps, phone: string) => hashes(deps, { phone, ip: '' }).phoneHash;
const since = (ms: number) => ({ $gte: new Date(Date.now() - ms) });

export async function note(deps: Deps, who: Caller, kind: Kind, reason?: string): Promise<void> {
  const at = new Date();
  await SignInEvent.create({
    ...hashes(deps, who),
    kind,
    reason,
    at,
    expiresAt: new Date(at.getTime() + KEEP[kind]),
  });
}

/** Removes a person's sign-in history when their account goes. */
export const forget = (deps: Deps, phone: string) =>
  SignInEvent.deleteMany({ phoneHash: markOf(deps, phone) });

async function refuse(
  deps: Deps,
  who: Caller,
  reason: string,
  by: 'phone' | 'device' | 'ip',
): Promise<never> {
  await note(deps, who, 'refused', reason);
  // One line a day for each source, so an attack can't bury the audit log.
  const { used } = await count(`sign-in-flag:${by}:${hashes(deps, who)[`${by}Hash`]}:${reason}`, DAY / 1000);
  if (used === 1)
    await audit({
      actor: 'system:sign-in',
      action: `Refused sign-in: ${reason}`,
      target:
        by === 'phone'
          ? `Number ending ${who.phone.slice(-3)}`
          : by === 'device'
            ? 'One device'
            : 'One network',
      ip: who.ip,
      outcome: 'denied',
    });
  throw tooMany(3600, 'We couldn’t sign you in just now. Try again in an hour, or call KIOSK support.');
}

/** Whether this device has signed in to this number before. */
export async function knows(deps: Deps, who: Caller): Promise<boolean> {
  const { phoneHash, deviceHash } = hashes(deps, who);
  return Boolean(deviceHash && (await SignInEvent.exists({ phoneHash, deviceHash, kind: 'verified' })));
}

/**
 * Looks at the number, the device and how earlier codes were used. A busy address only leads to a closer look:
 * nobody is refused for the address alone. Someone back on a device that has signed in to this number before is
 * always let through here, so an attacker can't lock a person out of their own account.
 */
async function inspect(deps: Deps, who: Caller, busy: { limit: number; key: string }): Promise<void> {
  const { phoneHash, deviceHash, ipHash } = hashes(deps, who);
  const { used } = await count(`${busy.key}:${who.ip}`, HOUR / 1000);
  if (await knows(deps, who)) return;

  if ((await SignInEvent.count({ phoneHash, kind: 'wrong_code', at: since(DAY) })) >= WRONG_PER_PHONE)
    await refuse(deps, who, 'too many wrong codes for one number', 'phone');

  if (deviceHash) {
    const wrong = await SignInEvent.count({ deviceHash, kind: 'wrong_code', at: since(DAY) });
    if (wrong >= WRONG_PER_DEVICE) await refuse(deps, who, 'too many wrong codes from one device', 'device');
    const numbers = await SignInEvent.distinct('phoneHash', { deviceHash, kind: 'sent', at: since(DAY) });
    if (numbers.length >= NUMBERS_PER_DEVICE && !numbers.includes(phoneHash))
      await refuse(deps, who, 'too many numbers from one device', 'device');
  }

  if (used <= busy.limit) return;
  if (deviceHash && (await SignInEvent.exists({ deviceHash, kind: 'verified' }))) return;
  const here = { ipHash, at: since(HOUR) };
  const [sent, verified] = await Promise.all([
    SignInEvent.count({ ...here, kind: 'sent' }),
    SignInEvent.count({ ...here, kind: 'verified' }),
  ]);
  if (verified < sent * REAL_CROWD)
    await refuse(deps, who, 'busy network, unknown device, and most codes sent there go unused', 'ip');
}

export const beforeCode = (deps: Deps, who: Caller) =>
  inspect(deps, who, { limit: IP_CODES_PER_HOUR, key: 'otp-ip' });
export const beforeCheck = (deps: Deps, who: Caller) =>
  inspect(deps, who, { limit: IP_CHECKS_PER_HOUR, key: 'verify-ip' });

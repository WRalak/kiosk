import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

type HashPurpose =
  | 'session'
  | 'refresh'
  | 'admin-session'
  | 'admin-link'
  | 'otp'
  | 'sign-in'
  | 'delivery-pin'
  | 'promo-phone'
  | 'live-ticket'
  | 'file-link'
  | 'referral-phone'
  | 'ad-viewer'
  | 'recipient-phone'
  | 'recipient-token'
  | 'recipient-link'
  | 'national-id';

/** Every keyed operation in the API, each with its own key derived from SESSION_PEPPER. */
export class Vault {
  constructor(private readonly pepper: string) {}

  private key(purpose: string): Buffer {
    return Buffer.from(hkdfSync('sha256', this.pepper, 'kiosk', purpose, 32));
  }

  hash(purpose: HashPurpose, value: string): string {
    return createHmac('sha256', this.key(purpose)).update(value).digest('base64url');
  }

  /** A repeatable 32-bit number for `value` that can't be guessed without the secret. */
  number(purpose: 'delivery-pin', value: string): number {
    return createHmac('sha256', this.key(`${purpose}-value`))
      .update(value)
      .digest()
      .readUInt32BE(0);
  }

  encrypt(plain: string, purpose: 'totp-secret' | 'national-id' = 'totp-secret'): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(purpose), iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }

  decrypt(sealed: string, purpose: 'totp-secret' | 'national-id' = 'totp-secret'): string {
    const data = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key(purpose), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  }
}

/** Without letters and digits that are easily confused when read out. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Something short to quote on the phone, such as KB-7K2M9QXA. */
export const newReference = (prefix: string) =>
  `${prefix}-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
export const newToken = () => randomBytes(32).toString('base64url');
export const newOtp = () => randomInt(0, 1_000_000).toString().padStart(6, '0');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  return Array.from(randomBytes(32), (b) => BASE32[b & 31]).join('');
}

/** RFC 6238: SHA-1, 6 digits, 30-second steps, as every authenticator app expects. */
export function totpAt(secret: string, step: number): string {
  const bits = Array.from(secret, (c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const value = mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff;
  return (value % 1_000_000).toString().padStart(6, '0');
}

export const totpStep = (now = Date.now()) => Math.floor(now / 30_000);

/** Returns the matching time step (one either side allowed for clock drift), or null. */
export function matchTotp(secret: string, code: string, lastStep: number, now = Date.now()): number | null {
  const current = totpStep(now);
  for (const step of [current, current - 1, current + 1])
    if (step > lastStep && safeEqual(totpAt(secret, step), code)) return step;
  return null;
}

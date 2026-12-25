import { isIP } from 'node:net';
import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** The cookie holds the API session token encrypted, so a copied cookie jar is useless without the secret. */
const key = (secret: string) => createHash('sha256').update(secret).digest();

export function seal(text: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
export function unseal(sealed: string | undefined, secret: string): string | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const open = createDecipheriv('aes-256-gcm', key(secret), raw.subarray(0, 12), { authTagLength: 16 });
    open.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString('utf8');
  } catch {
    return null;
  }
}
/** The token, and when it was given out, so the console knows when to ask for a new one. */
export const sealSession = (token: string, secret: string, now = Date.now()) =>
  seal(`${token}.${now}`, secret);
export function openSession(sealed: string | undefined, secret: string) {
  const [token, since] = (unseal(sealed, secret) ?? '').split('.');
  return token ? { token, since: Number(since) || 0 } : null;
}
/** The browser's address, counted from the right: each trusted proxy adds one entry. */
export function clientIp(forwarded: string | null, hops: number): string | null {
  const list = (forwarded ?? '').split(',').map((x) => x.trim());
  const found = hops > 0 ? list.at(-hops) : undefined;
  return found && isIP(found) ? found : null;
}

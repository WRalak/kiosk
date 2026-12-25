import 'server-only';
import { adminMe } from '@kiosk/validation';
import { cookies, headers } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import type { z } from 'zod';
import { pickCountry } from './country';
import { env } from './env';
import { nameCategories } from './format';
import { clientIp, openSession, sealSession } from './seal';
import { sessionCookie } from './session';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export async function startSession(token: string, expiresAt: string) {
  const { ADMIN_SESSION_SECRET, KIOSK_ENV } = env();
  const { name, options } = sessionCookie(KIOSK_ENV);
  (await cookies()).set(name, sealSession(token, ADMIN_SESSION_SECRET), {
    ...options,
    expires: new Date(expiresAt),
  });
}
export async function endSession() {
  const { name, options } = sessionCookie(env().KIOSK_ENV);
  (await cookies()).delete({ name, path: options.path, secure: options.secure });
}
const token = async () => {
  const { ADMIN_SESSION_SECRET, KIOSK_ENV } = env();
  const cookie = (await cookies()).get(sessionCookie(KIOSK_ENV).name)?.value;
  return openSession(cookie, ADMIN_SESSION_SECRET)?.token ?? null;
};

/** Every call goes from this server to the API. The browser never holds the token or the API's address. */
export async function call<S extends z.ZodType>(
  method: string,
  path: string,
  schema: S,
  body?: unknown,
  bearer?: string | null,
): Promise<z.output<S>> {
  const from = await headers();
  const ip = clientIp(from.get('x-forwarded-for'), env().TRUST_PROXY_HOPS);
  const country = await pickCountry();
  const using = bearer === undefined ? await token() : bearer;
  let res: Response;
  try {
    res = await fetch(env().API_URL + path, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
      headers: {
        'X-Country': country,
        'X-Service-Token': env().ADMIN_SERVICE_TOKEN,
        // Kept with each sign-in and in the audit log.
        'User-Agent': (from.get('user-agent') ?? '').slice(0, 300),
        ...(ip && { 'X-Client-Ip': ip }),
        ...(using && { Authorization: `Bearer ${using}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFailure(503, 'KIOSK can’t be reached right now. Try again in a moment.');
  }
  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok)
    throw new ApiFailure(
      res.status,
      data?.error?.message ?? 'Something went wrong. Try again.',
      data?.error?.fields,
    );
  return schema.parse(data);
}

/** For pages. Signed out goes to sign-in, a section this role can't open is a 403, a missing record a 404. */
export async function load<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>> {
  try {
    // The names of the categories come with it, so they are there before any page is drawn.
    if (path !== '/me') await whoAmI();
    return await call('GET', `/v1/admin${path}`, schema);
  } catch (e) {
    if (e instanceof ApiFailure) {
      if (e.status === 401) redirect('/sign-in');
      if (e.status === 403) forbidden();
      if (e.status === 404 || e.status === 400) notFound();
    }
    throw e;
  }
}
/** The same, with null for anything this person can't open or that isn't there. */
export async function mayLoad<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S> | null> {
  try {
    return await call('GET', `/v1/admin${path}`, schema);
  } catch (e) {
    if (e instanceof ApiFailure && [403, 404].includes(e.status)) return null;
    throw e;
  }
}
/** Once per request, however many parts of the page ask. */
export const whoAmI = cache(async () => {
  const me = await load('/me', adminMe);
  nameCategories(me.categories);
  return me;
});

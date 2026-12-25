'use server';

import {
  adminOrder,
  adminRiderNow,
  adminSetUpBody,
  adminSetUpResponse,
  adminSignInBody,
  adminSignInResponse,
  joinInfo,
  keyResponse,
  lookupQuery,
  lookupResponse,
  objectId,
  okResponse,
  resetInfo,
  ticketResponse,
} from '@kiosk/validation';
import { COUNTRY_CODES, type CountryCode } from '@kiosk/shared-types';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { encode } from 'uqr';
import type { z } from 'zod';
import { ApiFailure, call, endSession, startSession } from './api';
import { resolve } from './actions-list';
import { COOKIE, pickCountry } from './country';
import { env } from './env';

export type Outcome =
  { ok: true; data: unknown } | { ok: false; message: string; fields?: Record<string, string[]> };
const failure = (e: unknown): Outcome => {
  if (!(e instanceof ApiFailure)) throw e;
  if (e.status === 401) return { ok: false, message: 'You’ve been signed out. Sign in again to carry on.' };
  return { ok: false, message: e.message, fields: e.fields };
};

export async function run(name: string, id: string | undefined, body: unknown): Promise<Outcome> {
  const action = resolve(String(name), id);
  if (!action) return { ok: false, message: 'That isn’t something the console can do.' };
  try {
    const data = await call(action.method, `/v1/admin${action.path}`, action.schema, body);
    revalidatePath('/', 'layout');
    return { ok: true, data };
  } catch (e) {
    return failure(e);
  }
}

export async function signIn(_before: string | null, form: FormData): Promise<string | null> {
  const body = adminSignInBody.safeParse({
    email: form.get('email'),
    password: form.get('password'),
    code: form.get('code') ?? undefined,
  });
  if (!body.success) return 'Check your work email, your password and the 6-digit code.';
  try {
    const { token, expiresAt, user } = await call(
      'POST',
      '/v1/admin/auth/sign-in',
      adminSignInResponse,
      body.data,
      null,
    );
    await startSession(token, expiresAt);
    await keepCountry(user.countries);
  } catch (e) {
    if (e instanceof ApiFailure) return e.message;
    throw e;
  }
  redirect('/');
}
export type Key = { key: string; code: boolean[][] };
export type SetUp = Key | { error: string };
const draw = (key: string, url: string): Key => ({ key, code: encode(url, { border: 2 }).data });
/** The code to scan is drawn here from KIOSK's own answer, so no other site ever sees the key. */
export async function setUp(email: string, password: string): Promise<SetUp> {
  const body = adminSetUpBody.safeParse({ email, password });
  if (!body.success) return { error: 'Enter your work email and the password you were given.' };
  try {
    const { key, url } = await call('POST', '/v1/admin/auth/set-up', adminSetUpResponse, body.data, null);
    return draw(key, url);
  } catch (e) {
    if (e instanceof ApiFailure) return { error: e.message };
    throw e;
  }
}
/** Calls made with a link from a message, by someone who isn't signed in. */
async function byLink<S extends z.ZodType>(path: string, schema: S, body: unknown) {
  try {
    return { ok: true as const, data: await call('POST', `/v1/admin/auth/${path}`, schema, body, null) };
  } catch (e) {
    if (!(e instanceof ApiFailure)) throw e;
    return { ok: false as const, message: [e.message, ...Object.values(e.fields).flat()].join(' ') };
  }
}
export const invitationFor = async (token: string) => byLink('invitation', joinInfo, { token });
export const resetFor = async (token: string) => byLink('reset-link', resetInfo, { token });
export const forgotten = async (email: string) => byLink('forgot', okResponse, { email });
export async function openWith(page: 'join' | 'reset', token: string, password: string, code?: string) {
  const answer = await byLink(page, keyResponse, { token, password, ...(code && { code }) });
  if (!answer.ok) return answer;
  const { email, key, url } = answer.data;
  return { ok: true as const, email, scan: key && url ? draw(key, url) : null };
}
/** Staff who don't work in the country chosen last start in one they do. */
async function keepCountry(allowed: CountryCode[]) {
  const now = await pickCountry();
  if (!allowed.includes(now) && allowed[0]) await setCountry(allowed[0]);
}
const setCountry = async (code: CountryCode) =>
  (await cookies()).set(COOKIE, code, {
    httpOnly: true,
    sameSite: 'strict',
    secure: env().KIOSK_ENV !== 'development',
    path: '/',
    maxAge: 365 * 86_400,
  });
/** Only a preference: the API refuses a country this person doesn't work in. */
export async function chooseCountry(form: FormData) {
  const code = COUNTRY_CODES.find((c) => c === form.get('country'));
  if (code) await setCountry(code);
  redirect('/');
}
export async function signOut() {
  await call('POST', '/v1/admin/auth/sign-out', okResponse).catch(() => null);
  await endSession();
  redirect('/sign-in');
}
/** Asked before a page refreshes itself, so that a moment without the API doesn't take away what is on the screen. */
export async function reachable(): Promise<boolean> {
  try {
    return (await fetch(`${env().API_URL}/health`, { cache: 'no-store', signal: AbortSignal.timeout(5_000) }))
      .ok;
  } catch {
    return false;
  }
}
export async function liveTicket() {
  try {
    return await call('POST', '/v1/admin/live-ticket', ticketResponse);
  } catch (e) {
    if (e instanceof ApiFailure) return null;
    throw e;
  }
}
export async function lookup(kind: string, q: string) {
  const query = lookupQuery.safeParse({ kind, q });
  if (!query.success) return [];
  try {
    const search = new URLSearchParams(query.data).toString();
    return (await call('GET', `/v1/admin/lookup?${search}`, lookupResponse)).options;
  } catch (e) {
    if (e instanceof ApiFailure) return [];
    throw e;
  }
}
/** What the map shows beside a marker. Null when it can't be opened, by this person or at all. */
async function card<S extends z.ZodType>(path: string, id: string, schema: S) {
  if (!objectId.safeParse(id).success) return null;
  try {
    return await call('GET', `/v1/admin${path.replace(':id', id)}`, schema);
  } catch (e) {
    if (e instanceof ApiFailure) return null;
    throw e;
  }
}
export const riderCard = async (id: string) => card('/riders/:id/now', id, adminRiderNow);
export const orderCard = async (id: string) => card('/orders/:id', id, adminOrder);

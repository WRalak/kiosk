'use server';

import {
  adminSignInBody,
  adminSignInResponse,
  lookupQuery,
  lookupResponse,
  okResponse,
  ticketResponse,
} from '@kiosk/validation';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ApiFailure, call, endSession, startSession } from './api';
import { resolve } from './actions-list';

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
    code: form.get('code'),
  });
  if (!body.success) return 'Enter your work email, password and 6-digit code.';
  try {
    const { token, expiresAt } = await call(
      'POST',
      '/v1/admin/auth/sign-in',
      adminSignInResponse,
      body.data,
      null,
    );
    await startSession(token, expiresAt);
  } catch (e) {
    if (e instanceof ApiFailure) return e.message;
    throw e;
  }
  redirect('/');
}
export async function signOut() {
  await call('POST', '/v1/admin/auth/sign-out', okResponse).catch(() => null);
  await endSession();
  redirect('/sign-in');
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

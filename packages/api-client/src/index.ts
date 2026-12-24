import { errorResponse, refreshResponse } from '@kiosk/validation';
import type { z } from 'zod';
import { API_URL } from './config';
import { useSettings } from './settings';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}
/** The request never got an answer: no signal, or the server can't be reached. */
export class OfflineError extends Error {}
/** Connected, but the answer took too long. It may still have been carried out. */
export class SlowError extends OfflineError {}

const TIMEOUT = 20_000;
/** How this run of the app is doing, sent with the next start. Counts only. */
export const wire = { requests: 0, failures: 0 };

let missed = 0;
const watchers = new Set<() => void>();
function heard(fromKiosk: boolean) {
  const before = reach.ok();
  missed = fromKiosk ? 0 : missed + 1;
  if (reach.ok() !== before) watchers.forEach((tell) => tell());
}
/**
 * Whether KIOSK answers. A phone can be connected and still not get through: Wi-Fi without internet, or a bundle
 * that has run out. One lost request says nothing, two in a row do.
 */
export const reach = {
  ok: () => missed < 2,
  watch: (tell: () => void) => {
    watchers.add(tell);
    return () => void watchers.delete(tell);
  },
};

export interface Keys {
  token: string;
  refreshToken: string;
}

/** Set by the session store. Kept here so the two files don't import each other. */
export const session = {
  token: null as string | null,
  refreshToken: null as string | null,
  /** Keeps a new pair of keys on the phone. */
  save: async (_keys: Keys): Promise<void> => {},
  expired: () => {},
  device: async (): Promise<string | null> => null,
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Options {
  /** Stops the request, for example when someone types another letter in a search. */
  signal?: AbortSignal | undefined;
}

async function send(method: Method, path: string, body?: object, { signal }: Options = {}) {
  const { token } = session;
  const device = token ? null : await session.device();
  const controller = new AbortController();
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    controller.abort();
  }, TIMEOUT);
  const stop = () => controller.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop);
  wire.requests++;
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        'X-Country': useSettings.getState().country,
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(device && { 'X-Device-Id': device }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
    const json: unknown = await res.json().catch(() => null);
    if (res.status >= 500) wire.failures++;
    // 502 to 504 come from the machine in front of KIOSK, when KIOSK itself doesn't answer.
    heard(res.status < 502 || res.status > 504);
    return { res, json, token };
  } catch (err) {
    if (signal?.aborted) throw err;
    wire.failures++;
    heard(false);
    throw slow ? new SlowError('Too slow') : new OfflineError('Offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

let swapping: Promise<boolean> | null = null;
/**
 * Swaps the sign-in keys once, however many requests found them out of date. False means signed out for good.
 * The new pair is on the phone before it is used, so closing the app halfway loses nothing.
 */
export function swapKeys(): Promise<boolean> {
  return (swapping ??= (async () => {
    const { refreshToken } = session;
    if (!refreshToken) return false;
    const { res, json } = await send('POST', '/v1/auth/refresh', { refreshToken });
    if (res.status === 401) return false;
    if (!res.ok) throw refusal(res.status, json);
    // Signed out while waiting: don't bring the keys back.
    if (session.refreshToken !== refreshToken) return session.token !== null;
    const keys = refreshResponse.parse(json);
    await session.save(keys);
    return true;
  })().finally(() => (swapping = null)));
}

function refusal(status: number, json: unknown): ApiError {
  const parsed = errorResponse.safeParse(json);
  const { code, message, fields, retryAfter } = parsed.success
    ? parsed.data.error
    : { code: 'UNKNOWN', message: 'Something went wrong. Try again.' };
  return new ApiError(status, code, message, fields, retryAfter);
}

/** Every response is checked against the shared schema, so a server change can't crash a screen later. */
export async function api<S extends z.ZodType>(
  method: Method,
  path: string,
  response: S,
  body?: object,
  options?: Options,
): Promise<z.output<S>> {
  let { res, json, token } = await send(method, path, body, options);
  if (res.status === 401 && token) {
    // Refused before anything was done, so asking again can't do it twice.
    const good = token === session.token ? await swapKeys() : session.token !== null;
    if (good) ({ res, json, token } = await send(method, path, body, options));
  }
  if (res.ok) return response.parse(json);
  // Ignore an answer about a session that has already been replaced.
  if (res.status === 401 && token && token === session.token) session.expired();
  throw refusal(res.status, json);
}

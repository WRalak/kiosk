import { errorResponse } from '@kiosk/shared';
import type { z } from 'zod';
import { API_URL } from './config';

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

/** Set by the session store. Kept here so the two files don't import each other. */
export const session = {
  token: null as string | null,
  expired: () => {},
  device: async (): Promise<string | null> => null,
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Every response is checked against the shared schema, so a server change can't crash a screen later. */
export async function api<S extends z.ZodType>(
  method: Method,
  path: string,
  response: S,
  body?: object,
): Promise<z.output<S>> {
  const token = session.token;
  const device = token ? null : await session.device();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  let res: Response;
  let json: unknown;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(device && { 'X-Device-Id': device }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
    json = await res.json().catch(() => null);
  } catch {
    throw new OfflineError('You’re offline');
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return response.parse(json);

  const parsed = errorResponse.safeParse(json);
  const { code, message, fields, retryAfter } = parsed.success
    ? parsed.data.error
    : { code: 'UNKNOWN', message: 'Something went wrong. Try again.' };
  // Ignore an answer about a session that has already been replaced.
  if (res.status === 401 && token && token === session.token) session.expired();
  throw new ApiError(res.status, code, message, fields, retryAfter);
}

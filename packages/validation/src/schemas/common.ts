import { here, ROLES } from '@kiosk/shared-types';
import { z } from 'zod';
import { normalisePhone } from '../phone';

/** Any way people write a number there in, the full number out. */
export const phoneInput = z
  .string()
  .max(20)
  .transform((value, ctx) => {
    const phone = normalisePhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: here().phone.hint });
      return z.NEVER;
    }
    return phone;
  });

export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'Not a valid id');
/** The key of a category. The API checks that it exists. */
export const categoryKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Choose a category from the list');
/** A delivery zone's name. The API checks that it exists. */
export const estate = z.string().trim().min(2).max(60);
export const isoDate = z.iso.datetime();
export const money = z.number().int().nonnegative();
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, for example 07:00');

export const errorResponse = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    fields: z.record(z.string(), z.array(z.string())).optional(),
    retryAfter: z.number().int().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponse>;

export const okResponse = z.object({ ok: z.literal(true) });
/** `waiting` is the request a second person has to approve. Nothing has changed yet when it is there. */
export const doneResponse = okResponse.extend({ waiting: objectId.optional() });

export const healthResponse = z.object({
  status: z.enum(['ok', 'unavailable']),
  /** Which build is running. Missing in development. */
  version: z.string().optional(),
});
/** Sent when the app opens: how long that took and how the time before went. Counts only, about nobody. */
export const appStartBody = z.strictObject({
  app: z.enum(ROLES).optional(),
  platform: z.enum(['android', 'ios']),
  version: z.string().max(40),
  startMs: z.number().int().min(0).max(120_000).nullable(),
  /** It closed while in use: a crash, or the phone ran out of memory. */
  broke: z.boolean(),
  requests: z.number().int().min(0).max(100_000),
  failures: z.number().int().min(0).max(100_000),
});

/** A crash in the app or console. Never put what someone typed in it. */
export const crashBody = z.object({
  source: z.enum(['app', 'console']),
  app: z.enum(ROLES).optional(),
  message: z.string().min(1).max(500),
  stack: z.string().max(4000).optional(),
  screen: z.string().max(100).optional(),
  version: z.string().max(40).optional(),
  platform: z.string().max(40).optional(),
});

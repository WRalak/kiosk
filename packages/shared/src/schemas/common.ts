import { z } from 'zod';
import { normalisePhone } from '../kenya';

/** Any accepted Kenyan format in, 254XXXXXXXXX out. */
export const phoneInput = z
  .string()
  .max(20)
  .transform((value, ctx) => {
    const phone = normalisePhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'Enter a Kenyan number: 07XX, 01XX or +254' });
      return z.NEVER;
    }
    return phone;
  });

export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'Not a valid id');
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

export const healthResponse = z.object({ status: z.enum(['ok', 'unavailable']) });

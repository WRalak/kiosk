/** The console's settings. Kept apart from env.ts so "npm run env:check" can use the same rules. */
import { KIOSK_ENVS, PLACEHOLDER_PHONE } from '@kiosk/shared-types';
import { z } from 'zod';

const secret = z.string().min(32, 'Use at least 32 random characters');
const url = z.url().transform((u) => u.replace(/\/$/, ''));
const blank = (v: unknown) => (typeof v === 'string' && !v.trim() ? undefined : v);

export const envSchema = z
  .object({
    KIOSK_ENV: z.enum(KIOSK_ENVS),
    API_URL: url,
    LIVE_URL: z.preprocess(blank, url.optional()),
    ADMIN_SESSION_SECRET: secret,
    ADMIN_SERVICE_TOKEN: secret,
    ADMIN_HOST: z.preprocess(blank, z.string().toLowerCase().optional()),
    TRUST_PROXY_HOPS: z.preprocess(blank, z.coerce.number().int().min(0).max(5).default(1)),
    /** Given to the browsers of signed-in staff, as Google requires. Limit it to the console's address in Google Cloud. */
    GOOGLE_MAPS_BROWSER_KEY: z.preprocess(
      blank,
      z
        .string()
        .trim()
        .regex(/^[\w.-]{20,200}$/, 'Must be a Google Maps key, copied whole')
        .optional(),
    ),
    /** Shown on the public pages. The app has its own copy: EXPO_PUBLIC_SUPPORT_PHONE. */
    SUPPORT_PHONE: z.preprocess(
      blank,
      z
        .string()
        .regex(/^[+\d][\d ]{8,15}$/, 'Must be a phone number')
        .default(PLACEHOLDER_PHONE),
    ),
    SUPPORT_EMAIL: z.preprocess(blank, z.email().optional()),
  })
  .superRefine((e, ctx) => {
    if (e.KIOSK_ENV !== 'production') return;
    if (!e.LIVE_URL?.startsWith('https://'))
      ctx.addIssue({
        code: 'custom',
        path: ['LIVE_URL'],
        message: 'Production needs the API’s public https address',
      });
    if (e.ADMIN_SESSION_SECRET === e.ADMIN_SERVICE_TOKEN)
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_SESSION_SECRET'],
        message: 'Must not be the same as ADMIN_SERVICE_TOKEN',
      });
    if (e.SUPPORT_PHONE === PLACEHOLDER_PHONE)
      ctx.addIssue({
        code: 'custom',
        path: ['SUPPORT_PHONE'],
        message: 'Production needs your real support number',
      });
    if (!e.ADMIN_HOST)
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_HOST'],
        message: 'Production needs the console’s host name',
      });
  });

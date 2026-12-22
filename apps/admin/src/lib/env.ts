import 'server-only';
import { KIOSK_ENVS, PLACEHOLDER_PHONE, SUPPORT_PHONE } from '@kiosk/shared';
import { z } from 'zod';

const secret = z.string().min(32, 'Use at least 32 random characters');
const url = z.url().transform((u) => u.replace(/\/$/, ''));
const blank = (v: unknown) => (v === '' ? undefined : v);

export const envSchema = z
  .object({
    KIOSK_ENV: z.enum(KIOSK_ENVS),
    API_URL: url,
    LIVE_URL: z.preprocess(blank, url.optional()),
    ADMIN_SESSION_SECRET: secret,
    ADMIN_SERVICE_TOKEN: secret,
    ADMIN_HOST: z.preprocess(blank, z.string().toLowerCase().optional()),
    TRUST_PROXY_HOPS: z.preprocess(blank, z.coerce.number().int().min(0).max(5).default(1)),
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
    if (!e.ADMIN_HOST)
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_HOST'],
        message: 'Production needs the console’s host name',
      });
  });
type Env = z.output<typeof envSchema>;

let loaded: Env | undefined;
/** Read on first use, so building the app needs no secrets. Values are never printed. */
export function env(): Env {
  if (loaded) return loaded;
  const result = envSchema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Check the console's settings: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  if (result.data.KIOSK_ENV === 'production' && SUPPORT_PHONE === PLACEHOLDER_PHONE)
    throw new Error('Put your real support number in SUPPORT_PHONE, in packages/shared/src/constants.ts.');
  return (loaded = result.data);
}

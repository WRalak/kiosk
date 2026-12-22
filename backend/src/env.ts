import { KIOSK_ENVS, phoneInput, TEST_OTP } from '@kiosk/shared';
import { z } from 'zod';

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);
const secret = z.string().min(32, 'must be at least 32 characters');

const reviewLogins = z
  .string()
  .default('[]')
  .transform((value, ctx) => {
    try {
      return JSON.parse(value || '[]') as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'must be JSON' });
      return z.NEVER;
    }
  })
  .pipe(
    z.array(
      z.object({
        phone: phoneInput,
        code: z
          .string()
          .regex(/^\d{6}$/)
          .refine((c) => c !== TEST_OTP, 'must not be the public test code'),
        expiresAt: z.coerce.date(),
      }),
    ),
  );

const schema = z
  .object({
    // No default: a production server with this missing must not fall back to test sign-ins.
    KIOSK_ENV: z.enum(KIOSK_ENVS),
    PORT: z.coerce.number().int().default(8787),
    LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a mongodb:// address'),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url())),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    SESSION_PEPPER: secret,
    ADMIN_SERVICE_TOKEN: secret,
    DARAJA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
    DARAJA_CONSUMER_KEY: optional,
    DARAJA_CONSUMER_SECRET: optional,
    DARAJA_SHORTCODE: optional,
    DARAJA_PASSKEY: optional,
    DARAJA_CALLBACK_BASE_URL: optional,
    MPESA_CALLBACK_SECRET: optional,
    /** For sending money: the API operator and its password, already encrypted with Safaricom's certificate. */
    DARAJA_INITIATOR: optional,
    DARAJA_SECURITY_CREDENTIAL: optional,
    /** The shortcode money is sent from, if it isn't the Paybill that collects it. */
    DARAJA_PAYOUT_SHORTCODE: optional,
    AT_API_KEY: optional,
    AT_USERNAME: optional,
    AT_SENDER_ID: optional,
    S3_ENDPOINT: optional,
    S3_BUCKET: optional,
    S3_ACCESS_KEY: optional,
    S3_SECRET_KEY: optional,
    S3_REGION: z.string().default('auto'),
    /** Where files go when there is no bucket. Development only. */
    UPLOAD_DIR: z.string().default('.uploads'),
    /** This API's own address, used in links to files on disk. Development only. */
    PUBLIC_API_URL: optional,
    REVIEW_LOGINS: reviewLogins,
    /** Told when something breaks. A Slack, Google Chat or Mattermost incoming webhook. */
    ALERT_WEBHOOK_URL: optional.pipe(z.url().optional()),
    /** Texted about critical problems only, separated by commas. */
    ALERT_PHONES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
      )
      .pipe(z.array(phoneInput).max(5)),
    /** Called every minute. An outside service raises the alarm when the calls stop. */
    HEARTBEAT_URL: optional.pipe(z.url().optional()),
    /** Set by the image build. Shown at /health, so a deployment can be checked. */
    RELEASE: optional,
  })
  .superRefine((env, ctx) => {
    if (env.KIOSK_ENV !== 'production') return;
    const fail = (key: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message: `${message} in production` });
    for (const key of [
      'DARAJA_CONSUMER_KEY',
      'DARAJA_CONSUMER_SECRET',
      'DARAJA_SHORTCODE',
      'DARAJA_PASSKEY',
      'DARAJA_CALLBACK_BASE_URL',
      'MPESA_CALLBACK_SECRET',
      'DARAJA_INITIATOR',
      'DARAJA_SECURITY_CREDENTIAL',
      'AT_API_KEY',
      'AT_USERNAME',
      'S3_ENDPOINT',
      'S3_BUCKET',
      'S3_ACCESS_KEY',
      'S3_SECRET_KEY',
    ] as const) {
      if (!env[key]) fail(key, 'is required');
    }
    if (env.DARAJA_ENV !== 'production') fail('DARAJA_ENV', 'must be "production"');
    if (env.AT_USERNAME === 'sandbox') fail('AT_USERNAME', 'must not be the sandbox');
    if (env.DARAJA_CALLBACK_BASE_URL && !env.DARAJA_CALLBACK_BASE_URL.startsWith('https://'))
      fail('DARAJA_CALLBACK_BASE_URL', 'must be https');
    if (env.MPESA_CALLBACK_SECRET && env.MPESA_CALLBACK_SECRET.length < 32)
      fail('MPESA_CALLBACK_SECRET', 'must be at least 32 characters');
    // It is part of an address, so anything else could be changed on the way.
    if (env.MPESA_CALLBACK_SECRET && !/^[A-Za-z0-9]+$/.test(env.MPESA_CALLBACK_SECRET))
      fail('MPESA_CALLBACK_SECRET', 'must be letters and digits only');
    if (env.S3_ENDPOINT && !env.S3_ENDPOINT.startsWith('https://')) fail('S3_ENDPOINT', 'must be https');
    if (env.CORS_ORIGINS.some((o) => !o.startsWith('https://'))) fail('CORS_ORIGINS', 'must all be https');
    if (env.SESSION_PEPPER === env.ADMIN_SERVICE_TOKEN)
      fail('ADMIN_SERVICE_TOKEN', 'must not be the same as SESSION_PEPPER');
    if (!env.ALERT_WEBHOOK_URL && !env.ALERT_PHONES.length)
      fail('ALERT_WEBHOOK_URL', 'or ALERT_PHONES is required, so someone hears about problems,');
  });

export type Env = z.infer<typeof schema>;

/** Throws one readable error naming every bad setting. Values are never included. */
export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`The API can't start. Fix these settings:\n${lines.join('\n')}`);
}

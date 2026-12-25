import { COUNTRY_CODES, KIOSK_ENVS, TEST_OTP } from '@kiosk/shared-types';
import { phoneInput } from '@kiosk/validation';
import { z } from 'zod';

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);
const secret = z.string('is missing').min(32, 'must be at least 32 characters');
const httpUrl = z.url({ protocol: /^https?$/, error: 'must be a web address, such as https://…' });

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

const shortcode = z.string().regex(/^\d{5,7}$/, 'must be 5 to 7 digits');

/**
 * What each outside service needs. The start-up check, "npm run env:check" and the console's System health page all
 * read this, so they can't disagree.
 */
export const SERVICES = {
  database: {
    label: 'Database (PostgreSQL)',
    needs: ['DATABASE_URL'],
    always: true,
    without: 'The API can’t start',
  },
  payments: {
    label: 'M-Pesa payments (Daraja)',
    needs: [
      'DARAJA_CONSUMER_KEY',
      'DARAJA_CONSUMER_SECRET',
      'DARAJA_SHORTCODE',
      'DARAJA_PASSKEY',
      'DARAJA_CALLBACK_BASE_URL',
      'MPESA_CALLBACK_SECRET',
    ],
    always: false,
    without: 'Payments are simulated',
  },
  payouts: {
    label: 'M-Pesa payouts and refunds',
    needs: ['DARAJA_INITIATOR', 'DARAJA_SECURITY_CREDENTIAL'],
    always: false,
    without: 'Payouts and refunds can’t be sent',
  },
  sms: {
    label: 'SMS and sign-in codes (Africa’s Talking)',
    needs: ['AT_API_KEY', 'AT_USERNAME'],
    always: false,
    without: 'No SMS is sent. Only the test code signs people in',
  },
  storage: {
    label: 'Photos and documents (S3 or R2)',
    needs: ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'],
    always: false,
    without: 'Files are kept on this computer’s disk',
  },
  email: {
    label: 'Email to staff (SMTP)',
    needs: ['SMTP_URL', 'MAIL_FROM', 'ADMIN_URL'],
    always: false,
    /** Production starts without it: links are then shown to whoever made them. */
    extra: true,
    without: 'Invitation and password links are shown to the person who makes them, to pass on',
  },
} as const;

const schema = z
  .object({
    // No default: a production server with this missing must not fall back to test sign-ins.
    KIOSK_ENV: z.enum(KIOSK_ENVS, `must be ${KIOSK_ENVS.join(', ')}`),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8787),
    LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
    DATABASE_URL: z
      .string('is missing. On your own computer, "npm run db:up" starts a database and fills it in')
      .regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// address')
      .refine((u) => !/[<>[\]]/.test(u), 'still has a placeholder such as [YOUR-PASSWORD] in it')
      .refine(URL.canParse, 'can’t be read. In the password, write @ as %40, # as %23 and / as %2F')
      .refine(
        (u) => !URL.canParse(u) || new URL(u).pathname.length > 1,
        'must name the database: end it with /kiosk',
      ),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim().replace(/\/$/, ''))
          .filter(Boolean),
      )
      .pipe(z.array(httpUrl.refine((o) => URL.canParse(o) && new URL(o).origin === o, 'must have no path'))),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    SESSION_PEPPER: secret,
    ADMIN_SERVICE_TOKEN: secret,
    /** Staff sign in with a password alone. Your own computer only: the API won't start with it anywhere else. */
    ADMIN_SKIP_CODE: optional.pipe(z.enum(['true', 'false']).optional()).transform((v) => v === 'true'),
    DARAJA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
    DARAJA_CONSUMER_KEY: optional,
    DARAJA_CONSUMER_SECRET: optional,
    DARAJA_SHORTCODE: optional.pipe(shortcode.optional()),
    DARAJA_PASSKEY: optional,
    DARAJA_CALLBACK_BASE_URL: optional.pipe(httpUrl.optional()),
    MPESA_CALLBACK_SECRET: optional,
    /** For sending money: the API operator and its password, already encrypted with Safaricom's certificate. */
    DARAJA_INITIATOR: optional,
    DARAJA_SECURITY_CREDENTIAL: optional,
    /** The shortcode money is sent from, if it isn't the Paybill that collects it. */
    DARAJA_PAYOUT_SHORTCODE: optional.pipe(shortcode.optional()),
    /** Other payment providers. Each is off until its settings are filled in. */
    AIRTEL_CLIENT_ID: optional,
    AIRTEL_CLIENT_SECRET: optional,
    /** Where Airtel has approved the app, such as KE,UG. */
    AIRTEL_COUNTRIES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(COUNTRY_CODES))),
    MTN_SUBSCRIPTION_KEY_UG: optional,
    MTN_API_USER_UG: optional,
    MTN_API_KEY_UG: optional,
    MTN_SUBSCRIPTION_KEY_RW: optional,
    MTN_API_USER_RW: optional,
    MTN_API_KEY_RW: optional,
    MTN_SUBSCRIPTION_KEY_GH: optional,
    MTN_API_USER_GH: optional,
    MTN_API_KEY_GH: optional,
    PAYSTACK_SECRET_KEY_KE: optional,
    PAYSTACK_SECRET_KEY_GH: optional,
    PAYSTACK_SECRET_KEY_NG: optional,
    AT_API_KEY: optional,
    AT_USERNAME: optional,
    AT_SENDER_ID: optional,
    S3_ENDPOINT: optional.pipe(httpUrl.optional()),
    S3_BUCKET: optional,
    S3_ACCESS_KEY: optional,
    S3_SECRET_KEY: optional,
    S3_REGION: z.string().default('auto'),
    /** Where files go when there is no bucket. Development only. */
    UPLOAD_DIR: z.string().default('.uploads'),
    /** This API's own address, used in links to files on disk. Development only. */
    PUBLIC_API_URL: optional.pipe(httpUrl.optional()),
    REVIEW_LOGINS: reviewLogins,
    /** Any mail service: smtps://name:password@host:465, or smtp:// and port 587. */
    SMTP_URL: optional.pipe(
      z
        .url({ protocol: /^smtps?$/, error: 'must be like smtps://name:password@mail.example.com:465' })
        .optional(),
    ),
    /** Such as KIOSK <staff@kiosk.co.ke>. */
    MAIL_FROM: optional.pipe(z.string().regex(/@/, 'must have an email address in it').optional()),
    /** Where the console is, for the links in those emails. */
    ADMIN_URL: optional.pipe(httpUrl.optional()),
    /** KIOSK's website, for the private link a recipient gets. Without it their SMS has no link. */
    SITE_URL: optional.pipe(httpUrl.optional()),
    /** Told when something breaks. A Slack, Google Chat or Mattermost incoming webhook. */
    ALERT_WEBHOOK_URL: optional.pipe(httpUrl.optional()),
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
    HEARTBEAT_URL: optional.pipe(httpUrl.optional()),
    /** Set by the image build. Shown at /health, so a deployment can be checked. */
    RELEASE: optional,
  })
  .superRefine((env, ctx) => {
    if (env.ADMIN_SKIP_CODE && env.KIOSK_ENV !== 'development')
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_SKIP_CODE'],
        message: 'only works in development. Remove it',
      });
    // Several accounts and keys go together. Half of a set would look ready and then fail.
    const whole = [
      ['AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET', 'AIRTEL_COUNTRIES'],
      ...(['UG', 'RW', 'GH'] as const).map((c) =>
        (['MTN_SUBSCRIPTION_KEY', 'MTN_API_USER', 'MTN_API_KEY'] as const).map((k) => `${k}_${c}` as const),
      ),
    ] as (keyof typeof env)[][];
    for (const set of whole) {
      const missing = set.filter((k) => !String((env[k] as unknown) ?? ''));
      if (missing.length && missing.length < set.length)
        for (const key of missing)
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `is missing. It goes with ${set.join(', ')}`,
          });
    }
    for (const c of ['KE', 'GH', 'NG'] as const) {
      const key = env[`PAYSTACK_SECRET_KEY_${c}`];
      if (key && key.startsWith('sk_live_') !== (env.KIOSK_ENV === 'production'))
        ctx.addIssue({
          code: 'custom',
          path: [`PAYSTACK_SECRET_KEY_${c}`],
          message: 'must start with sk_live_ in production and sk_test_ everywhere else',
        });
    }
    if (env.KIOSK_ENV !== 'production') {
      // Half a service looks set up but quietly does nothing, so say which half is missing.
      for (const service of serviceStates(env))
        if (service.state === 'part')
          for (const key of service.missing)
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: `is missing. ${service.label} needs all of its settings, or none`,
            });
      // Anyone can sign in with the public test code here, so real money must be out of reach.
      if (env.DARAJA_ENV === 'production')
        ctx.addIssue({
          code: 'custom',
          path: ['DARAJA_ENV'],
          message: 'must be "sandbox" unless KIOSK_ENV is "production"',
        });
      return;
    }
    const fail = (key: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message: `${message} in production` });
    for (const service of serviceStates(env))
      if (service.extra && service.state === 'part')
        for (const key of service.missing)
          fail(key, `goes with ${SERVICES.email.needs.join(', ')} and is required`);
    if (env.SITE_URL && !env.SITE_URL.startsWith('https://')) fail('SITE_URL', 'must be https');
    if (env.ADMIN_URL && !env.ADMIN_URL.startsWith('https://')) fail('ADMIN_URL', 'must be https');
    for (const { needs, always, ...rest } of Object.values(SERVICES))
      if (!always && !('extra' in rest)) for (const key of needs) if (!env[key]) fail(key, 'is required');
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
export const ENV_NAMES = Object.keys(schema.shape);

export interface ServiceState {
  label: string;
  /** "set" means filled in. It doesn't mean the service has accepted it. */
  state: 'set' | 'part' | 'off';
  missing: string[];
  without: string;
  /** Production starts without it. */
  extra: boolean;
}
/** The example comes with the sandbox shortcode and the console's address, and makes the callback secret. Alone they mean nothing. */
const ALONE = new Set(['DARAJA_SHORTCODE', 'MPESA_CALLBACK_SECRET', 'ADMIN_URL']);
/** Which services are filled in. Names only, never values. */
export function serviceStates(source: Partial<Record<string, unknown>>): ServiceState[] {
  return Object.values(SERVICES).map(({ label, needs, without, ...rest }) => {
    const missing = needs.filter((key) => !source[key]);
    const started = needs.some((key) => !ALONE.has(key) && source[key]);
    return {
      label,
      state: !missing.length ? 'set' : started ? 'part' : 'off',
      missing,
      without,
      extra: 'extra' in rest,
    };
  });
}

/** Throws one readable error naming every bad setting. Values are never included. */
export function loadEnv(source: Record<string, string | undefined>): Env {
  // A name with nothing after it is the same as leaving it out.
  const filled = Object.fromEntries(Object.entries(source).filter(([, v]) => v?.trim()));
  const result = schema.safeParse(filled);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`The API can't start. Fix these settings:\n${lines.join('\n')}`);
}

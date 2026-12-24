/** npm run admin:create -w @kiosk/backend -- --email a@kiosk.co.ke --name "Amina" --role super_admin */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { ADMIN_ROLES } from '@kiosk/shared-types';
import { encode } from 'uqr';
import { z } from 'zod';
import { connectDb, disconnectDb } from '../src/db';
import { loadEnv } from '../src/env';
import { AdminUser } from '../src/models/admin';
import { hashPassword } from '../src/services/admin-auth';
import { audit } from '../src/services/audit';
import { newTotpSecret, Vault } from '../src/services/crypto';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' } },
});
const input = z
  .object({ email: z.email().toLowerCase(), name: z.string().min(2), role: z.enum(ADMIN_ROLES) })
  .parse(values);
const env = loadEnv(process.env);
await connectDb(env.DATABASE_URL);
if (await AdminUser.exists({ email: input.email })) {
  console.error(
    `${input.email} already has an account. Its password and key can’t be shown again.
If you don’t have them, run this again with another email. That one can give
${input.email} a new password in the console: Configuration, Staff, New password.`,
  );
  await disconnectDb();
  process.exit(1);
}
const password = randomBytes(15).toString('base64url');
const secret = newTotpSecret();
await AdminUser.create({
  ...input,
  passwordHash: await hashPassword(password),
  totpSecret: new Vault(env.SESSION_PEPPER).encrypt(secret),
});
await audit({
  actor: 'command line',
  action: `Created staff member (${input.role})`,
  target: input.email,
  outcome: 'ok',
});
await disconnectDb();
/** Two rows of squares to a line of text, black on white whatever the window's own colours are. */
const picture = (text: string) => {
  const { data } = encode(text, { border: 2 });
  return data
    .flatMap((row, y) =>
      y % 2
        ? []
        : [row.map((top, x) => (top ? (data[y + 1]?.[x] ? '█' : '▀') : data[y + 1]?.[x] ? '▄' : ' '))],
    )
    .map((line) => `  \x1b[30;107m${line.join('')}\x1b[0m`)
    .join('\n');
};
const url = `otpauth://totp/KIOSK%20Admin:${encodeURIComponent(input.email)}?secret=${secret}&issuer=KIOSK%20Admin`;
console.log(`Created ${input.email} (${input.role}). These are shown once:
  Password:          ${password}
  Authenticator key: ${secret}
  Authenticator URL: ${url}
${process.stdout.isTTY ? `\nOr scan this with your authenticator app:\n\n${picture(url)}\n` : ''}`);

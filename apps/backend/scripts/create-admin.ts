/** npm run admin:create -w @kiosk/backend -- --email a@kiosk.co.ke --name "Amina" --role super_admin */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { ADMIN_ROLES } from '@kiosk/shared-types';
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
console.log(`Created ${input.email} (${input.role}). These are shown once:
  Password:          ${password}
  Authenticator key: ${secret}
  Authenticator URL: otpauth://totp/KIOSK%20Admin:${encodeURIComponent(input.email)}?secret=${secret}&issuer=KIOSK%20Admin`);

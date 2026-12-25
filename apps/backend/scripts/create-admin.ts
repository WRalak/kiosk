/** npm run admin:create -w @kiosk/backend -- --email a@kiosk.co.ke --name "Amina" --role super_admin */
import { parseArgs } from 'node:util';
import { ADMIN_ROLES } from '@kiosk/shared-types';
import { z } from 'zod';
import { connectDb, disconnectDb } from '../src/db';
import { loadEnv } from '../src/env';
import { AdminUser } from '../src/models/admin';
import { freshLogin } from '../src/services/admin-auth';
import { audit } from '../src/services/audit';
import { Vault } from '../src/services/crypto';

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' } },
});
const input = z
  .object({ email: z.email().toLowerCase(), name: z.string().min(2), role: z.enum(ADMIN_ROLES) })
  .parse(values);
const env = loadEnv(process.env);
await connectDb(env.DATABASE_URL);
const { stored, password } = await freshLogin(new Vault(env.SESSION_PEPPER));
const known = await AdminUser.findOne({ email: input.email });
// Someone who never signed in can start again. Anyone else goes through a colleague, so that it is noticed.
const renewed =
  known &&
  (await AdminUser.updateOne(
    { id: known.id, setUpUntil: { $exists: true } },
    { $set: stored, $unset: { lockedUntil: 1 } },
  ));
if (known && !renewed?.matchedCount) {
  console.error(
    `${input.email} already has an account and has signed in with it. If the password or phone is lost, another
super admin can help in the console: Configuration, Staff, New password. If there is no other, run this again with
another email.`,
  );
  await disconnectDb();
  process.exit(1);
}
if (!known) await AdminUser.create({ ...input, ...stored });
const role = known?.role ?? input.role;
await audit({
  actor: 'command line',
  action: known ? 'Made a new first password' : `Created staff member (${role})`,
  target: input.email,
  outcome: 'ok',
});
await disconnectDb();
console.log(`${known ? 'New password for' : 'Created'} ${input.email} (${role}). It is shown once:

  Password: ${password}

Within 24 hours, open the console's sign-in page, choose "First time here?" and scan the code with your phone.`);

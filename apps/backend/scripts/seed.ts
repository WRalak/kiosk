/** npm run seed            fills an empty database
 *  npm run seed -- --reset deletes everything first */
import { connectDb, disconnectDb, migrateDb } from '../src/db';
import { loadEnv } from '../src/env';
import { clearDatabase, isEmpty, seed } from '../src/seed';
import { Vault } from '../src/services/crypto';

const env = loadEnv(process.env);
if (env.KIOSK_ENV === 'production') {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}
await migrateDb(env.DATABASE_URL);
await connectDb(env.DATABASE_URL);
if (process.argv.includes('--reset')) await clearDatabase();
else if (!(await isEmpty())) {
  console.error(
    'This database already has data. Run "npm run seed -- --reset" to delete it and start again.',
  );
  await disconnectDb();
  process.exit(1);
}
const logins = await seed(new Vault(env.SESSION_PEPPER));
await disconnectDb();
console.log(`Seeded. Sign in to the app with code 246810:
  0712 345 678  customer (Amina)
  0722 000 001  owner of Mama Wanjiku Kiosk
  0798 551 220  rider (Kevin)
  0711 000 003  all three roles

Staff logins, shown once. Add each key to an authenticator app:`);
for (const l of logins) console.log(`  ${l.role}\n    ${l.email}  password ${l.password}  key ${l.secret}`);

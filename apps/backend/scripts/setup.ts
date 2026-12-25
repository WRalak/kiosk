/** npm run setup   prepares a new database: delivery zones, and accounts for the logins in REVIEW_LOGINS.
 *  Safe to run again, and safe in production: it only adds what is missing. */
import { connectDb, disconnectDb } from '../src/db';
import { loadEnv } from '../src/env';
import { setupCategories, setupReviewers, setupRoles, setupZones } from '../src/setup';

const env = loadEnv(process.env);
await connectDb(env.DATABASE_URL);
await setupRoles();
await setupCategories();
const zones = await setupZones();
const reviewers = await setupReviewers(env.REVIEW_LOGINS);
await disconnectDb();
console.log(`Delivery zones added: ${zones}. Store review logins ready: ${reviewers}.`);

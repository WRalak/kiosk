/** npm run migrate   brings the database's tables up to date. Safe to run again: finished changes are skipped. */
import { migrateDb } from '../src/db';

// Only this address is needed, so it can run with a database user that the API itself never gets.
const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing.');
await migrateDb(url);
console.log('The database’s tables are up to date.');

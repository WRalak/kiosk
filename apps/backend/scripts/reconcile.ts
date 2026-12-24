/** npm run reconcile   compares the ledger with orders, payments and payouts. Changes nothing.
 *  npm run reconcile -- --days 400   looks further back. Ends with code 1 if anything disagrees. */
import { parseArgs } from 'node:util';
import { connectDb, disconnectDb } from '../src/db';
import { loadEnv } from '../src/env';
import { reconcile } from '../src/services/reconcile';

const { values } = parseArgs({ options: { days: { type: 'string', default: '30' } } });
await connectDb(loadEnv(process.env).DATABASE_URL);
const found = await reconcile(Number(values.days));
await disconnectDb();
for (const m of found) console.error(`${m.title}: ${m.detail}`);
if (found.length) process.exitCode = 1;
else console.log('The ledger agrees with every order, payment and payout.');

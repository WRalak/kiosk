import mongoose from 'mongoose';
import '../src/app';
import { APPEND_ONLY } from '../src/models/types';

/**
 * Prints the database permissions the API needs, and no more. The API's code already refuses to change history; with
 * this role the database refuses too, whoever holds the API's password. Nothing is connected to or changed.
 *
 *   npm run db:role -- kiosk
 */
const db = process.argv[2] ?? 'kiosk';
const everyday = [
  'find',
  'insert',
  'update',
  'remove',
  'createIndex',
  'createCollection',
  'listIndexes',
  'dropIndex',
];
const history = everyday.filter((action) => action !== 'update' && action !== 'remove');
const names = Object.values(mongoose.models)
  .map((model) => model.collection.name)
  .sort();
const role = {
  role: 'kioskApi',
  privileges: [
    ...names.map((collection) => ({
      resource: { db, collection },
      actions: APPEND_ONLY.includes(collection) ? history : everyday,
    })),
    { resource: { db, collection: '' }, actions: ['listCollections', 'dbStats'] },
  ],
  roles: [],
};
process.stdout.write(
  `// Run in mongosh as an administrator, connected to "${db}".\n` +
    `db.createRole(${JSON.stringify(role, null, 2)});\n` +
    `db.createUser({ user: "kiosk-api", pwd: passwordPrompt(), roles: ["kioskApi"] });\n`,
);

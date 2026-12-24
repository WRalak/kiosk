import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, inject } from 'vitest';
import { createDatabase } from '../scripts/postgres';
import { connectDb, disconnectDb } from '../src/db';
import { clearDatabase } from '../src/seed';
import { setupZones } from '../src/setup';
import { settled } from './helpers';

beforeAll(async () => {
  const url = new URL(inject('databaseUrl'));
  url.pathname = `/test_${randomUUID().replaceAll('-', '')}`;
  await createDatabase(url.toString(), 'ready_made');
  await connectDb(url.toString());
});

beforeEach(async () => {
  await clearDatabase();
  await setupZones();
});

// Notices still being sent would otherwise look for records the next test has removed.
afterEach(() => settled().then(() => undefined));

afterAll(disconnectDb);

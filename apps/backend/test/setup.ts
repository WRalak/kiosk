import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, inject } from 'vitest';
import { connectDb, disconnectDb } from '../src/db';
import { setupZones } from '../src/setup';
import { settled } from './helpers';

beforeAll(async () => {
  const uri = new URL(inject('mongoUri'));
  uri.pathname = `/test-${randomUUID()}`;
  await connectDb(uri.toString());
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.collection.deleteMany({})));
  await setupZones();
});

// Notices still being sent would otherwise look for records the next test has removed.
afterEach(() => settled().then(() => undefined));

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
});

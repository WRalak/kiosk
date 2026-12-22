import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import { connectDb, disconnectDb } from '../src/db';

beforeAll(async () => {
  const uri = new URL(inject('mongoUri'));
  uri.pathname = `/test-${randomUUID()}`;
  await connectDb(uri.toString());
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.collection.deleteMany({})));
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
});

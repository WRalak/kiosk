import mongoose from 'mongoose';

mongoose.set('strictQuery', 'throw');

/** Connects, then builds every index, so uniqueness rules hold before the first request. */
export async function connectDb(uri: string): Promise<void> {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid')
    throw new Error('MongoDB must run as a replica set: orders and payments use transactions.');
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
}

export async function dbReady(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await mongoose.connection.db!.admin().ping({ maxTimeMS: 2000 });
    return true;
  } catch {
    return false;
  }
}

export const disconnectDb = () => mongoose.disconnect();

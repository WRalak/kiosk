import mongoose from 'mongoose';

mongoose.set('strictQuery', 'throw');

/** Connects, then builds every index, so uniqueness rules hold before the first request. */
export async function connectDb(uri: string): Promise<void> {
  await mongoose.connect(uri, {
    // Long enough for a replica set to choose a new primary, short enough that nobody stares at a spinner.
    serverSelectionTimeoutMS: 5000,
    autoIndex: false,
    // While disconnected, fail instead of queueing requests that nobody is waiting for any more.
    bufferCommands: false,
  });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid')
    throw new Error('MongoDB must run as a replica set: orders and payments use transactions.');
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
}

/** The database couldn't be reached. Nothing is wrong with the request, and it can be tried again. */
export const isDbDown = (err: unknown): boolean =>
  err instanceof Error &&
  /^Mongo(ose)?(ServerSelection|Network|NetworkTimeout|NotConnected|Topology\w*|PoolCleared\w*|WaitQueue\w*)Error$/.test(
    err.name,
  );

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

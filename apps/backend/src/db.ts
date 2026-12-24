import { setServers } from 'node:dns';
import mongoose from 'mongoose';

mongoose.set('strictQuery', 'throw');

const lookupFailed = (err: unknown) => {
  const { syscall, code } = err as NodeJS.ErrnoException;
  return /^query(Srv|Txt)$/.test(syscall ?? '') && code !== 'ENOTFOUND';
};

/** What to do about it, in plain words. The address itself holds a password, so it is never repeated. */
function explain(err: unknown): string {
  const { name = '', message = '', syscall = '' } = err as NodeJS.ErrnoException;
  if (syscall.startsWith('query'))
    return 'The database’s address can’t be looked up. Check the host name in MONGODB_URI and your internet connection.';
  if (/auth/i.test(message) && !/ServerSelection/.test(name))
    return 'The database refused the user name or password in MONGODB_URI.';
  if (/ServerSelection/.test(name))
    return 'The database doesn’t answer. With Atlas, allow this computer under Network Access and check that the cluster isn’t paused. With Docker, run "npm run db:up".';
  return 'The database connection failed.';
}

/** Connects, then builds every index, so uniqueness rules hold before the first request. */
export async function connectDb(uri: string): Promise<void> {
  const connect = () =>
    mongoose.connect(uri, {
      // Long enough for a replica set to choose a new primary, short enough that nobody stares at a spinner.
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      // While disconnected, fail instead of queueing requests that nobody is waiting for any more.
      bufferCommands: false,
    });
  try {
    await connect().catch((err: unknown) => {
      if (!lookupFailed(err)) throw err;
      // Atlas addresses need a kind of lookup that some Windows computers and home routers refuse, so ask public
      // servers instead. Only this kind of lookup changes: everything else still uses the computer's own.
      setServers(['1.1.1.1', '8.8.8.8']);
      return connect();
    });
  } catch (err) {
    throw new Error(explain(err), { cause: err });
  }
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

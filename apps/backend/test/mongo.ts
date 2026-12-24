import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

/** One replica set for the whole run; each test file uses its own database. */
export default async function setup(project: TestProject) {
  const mongo = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
      // Tests set their own clock. The server's cleaner goes by the real one and would delete their live records.
      args: ['--setParameter', 'ttlMonitorEnabled=false'],
    },
  });
  project.provide('mongoUri', mongo.getUri());
  return async () => {
    await mongo.stop();
  };
}

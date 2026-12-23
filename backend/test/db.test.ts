import dns from 'node:dns';
import mongoose from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import { connectDb } from '../src/db';

const uri = 'mongodb+srv://me:hidden-word@c.example.test/kiosk';
const failure = (props: object) => Object.assign(new Error('failed'), props);
const before = dns.getServers();
// Read from the module each time: setting the servers replaces its functions.
afterEach(() => {
  dns.setServers(before);
  vi.restoreAllMocks();
});

it('asks another DNS server when this computer’s refuses to look Atlas up', async () => {
  const refused = failure({ syscall: 'querySrv', code: 'ECONNREFUSED' });
  const connect = vi
    .spyOn(mongoose, 'connect')
    .mockRejectedValueOnce(refused)
    .mockResolvedValueOnce(mongoose);
  await connectDb(uri);
  expect(connect).toHaveBeenCalledTimes(2);
  expect(dns.getServers()).toEqual(['1.1.1.1', '8.8.8.8']);
});

it('says what to do, without the address or password', async () => {
  const cases = [
    [failure({ syscall: 'querySrv', code: 'ENOTFOUND' }), 'can’t be looked up'],
    [
      failure({ name: 'MongoServerError', message: 'bad auth : authentication failed' }),
      'user name or password',
    ],
    [failure({ name: 'MongooseServerSelectionError' }), 'Network Access'],
  ] as const;
  for (const [err, text] of cases) {
    const connect = vi.spyOn(mongoose, 'connect').mockRejectedValueOnce(err);
    await expect(connectDb(uri)).rejects.toThrow(text);
    expect(connect).toHaveBeenCalledTimes(1);
    connect.mockRestore();
  }
  expect(dns.getServers()).toEqual(before);
});

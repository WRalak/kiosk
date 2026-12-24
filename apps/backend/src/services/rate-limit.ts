import { tooMany } from '../http/errors';
import { RateLimit } from '../models/identity';

/** Counts one use of `key` in a fixed window. */
export async function count(key: string, windowSeconds: number): Promise<{ used: number; endsAt: Date }> {
  const window = Math.floor(Date.now() / 1000 / windowSeconds);
  const expiresAt = new Date((window + 1) * windowSeconds * 1000);
  const filter = { key: `${key}:${window}` };
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt } };
  const hit = await RateLimit.findOneAndUpdate(filter, update, { upsert: true }).orFail();
  return { used: hit.count, endsAt: expiresAt };
}

/** Counts one use of `key` and refuses once the limit is passed. */
export async function consume(
  key: string,
  limit: number,
  windowSeconds: number,
  message?: string,
): Promise<void> {
  const { used, endsAt } = await count(key, windowSeconds);
  if (used > limit) throw tooMany(Math.max(1, Math.ceil((endsAt.getTime() - Date.now()) / 1000)), message);
}

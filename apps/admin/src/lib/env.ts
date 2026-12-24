import 'server-only';
import type { z } from 'zod';
import { envSchema } from './settings';

type Env = z.output<typeof envSchema>;

let loaded: Env | undefined;
/** Read on first use, so building the app needs no secrets. Values are never printed. */
export function env(): Env {
  if (loaded) return loaded;
  const result = envSchema.safeParse(process.env);
  if (!result.success)
    throw new Error(
      `Check the console's settings: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  return (loaded = result.data);
}

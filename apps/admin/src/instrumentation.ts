/** Refuse to start with missing or weak settings, instead of failing on the first sign-in. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') (await import('./lib/env')).env();
}

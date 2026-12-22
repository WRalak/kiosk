import type { Instrumentation } from 'next';

/** Refuse to start with missing or weak settings, instead of failing on the first sign-in. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') (await import('./lib/env')).env();
}

/** Tells the API that a page broke, so it reaches System health and whoever is on call. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  // The API being away isn't the console's fault, and it couldn't be told anyway.
  if (message.startsWith('KIOSK can’t be reached')) return;
  const { env } = await import('./lib/env');
  await fetch(`${env().API_URL}/v1/crashes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Service-Token': env().ADMIN_SERVICE_TOKEN },
    body: JSON.stringify({
      source: 'console',
      message: message.slice(0, 500) || 'Unknown error',
      stack: stack?.slice(0, 4000),
      // The route's pattern, never the address, which can hold an id or a search.
      screen: context.routePath.slice(0, 100),
      platform: request.method,
    }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
};

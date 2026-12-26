import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import type { NextConfig } from 'next';

/**
 * This computer's own names and addresses. `next dev` sends its scripts only to `localhost` unless it is told of others,
 * and a page without its scripts looks right while none of its buttons work.
 */
const ownNames = () => [
  '127.0.0.1',
  hostname().toLowerCase(),
  `${hostname().toLowerCase()}.local`,
  ...Object.values(networkInterfaces()).flatMap((all) =>
    (all ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address),
  ),
];

export default {
  // Development only: a built console has no such rule.
  allowedDevOrigins: ownNames(),
  // In development Next would otherwise print what each action was given, passwords included.
  logging: { serverFunctions: false },
  transpilePackages: ['@kiosk/shared-types', '@kiosk/validation', '@kiosk/utilities', '@kiosk/design-tokens'],
  poweredByHeader: false,
  // A small folder with only what the server needs, for the container image.
  ...(process.env.STANDALONE && { output: 'standalone' as const }),
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  reactStrictMode: true,
  // Lets a page answer with a real 403.
  experimental: { authInterrupts: true },
} satisfies NextConfig;

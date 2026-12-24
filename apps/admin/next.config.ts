import { join } from 'node:path';
import type { NextConfig } from 'next';

export default {
  transpilePackages: ['@kiosk/shared-types', '@kiosk/validation', '@kiosk/utilities', '@kiosk/design-tokens'],
  poweredByHeader: false,
  // A small folder with only what the server needs, for the container image.
  ...(process.env.STANDALONE && { output: 'standalone' as const }),
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  reactStrictMode: true,
  // Lets a page answer with a real 403.
  experimental: { authInterrupts: true },
} satisfies NextConfig;

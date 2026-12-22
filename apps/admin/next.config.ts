import type { NextConfig } from 'next';

export default {
  transpilePackages: ['@kiosk/shared'],
  poweredByHeader: false,
  reactStrictMode: true,
  // Lets a page answer with a real 403.
  experimental: { authInterrupts: true },
} satisfies NextConfig;

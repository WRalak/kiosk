import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'api',
    globalSetup: './test/database.ts',
    setupFiles: './test/setup.ts',
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});

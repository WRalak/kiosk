import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Covers the app's own logic. Screens are checked by running the app. */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { name: 'mobile', include: ['test/**/*.test.ts'] },
});

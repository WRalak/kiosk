import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { projects: ['packages/utilities', 'apps/backend', 'apps/admin', 'mobile'] },
});

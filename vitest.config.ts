import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/{utilities,api-client,authentication,ui}',
      'apps/{backend,admin,customer,business,rider}',
    ],
  },
});

import { defineConfig } from 'drizzle-kit';

/** npm run db:change   writes the SQL for a change made in src/models. */
export default defineConfig({
  dialect: 'postgresql',
  casing: 'snake_case',
  schema: './src/models/index.ts',
  out: './migrations',
});

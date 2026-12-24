import { writeFileSync } from 'node:fs';
import { buildApi, createDeps } from '../src/app';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';

const env = loadEnv({
  KIOSK_ENV: 'development',
  DATABASE_URL: 'postgresql://localhost/unused',
  SESSION_PEPPER: 'x'.repeat(32),
  ADMIN_SERVICE_TOKEN: 'x'.repeat(32),
  LOG_LEVEL: 'silent',
});
const file = new URL('../openapi.json', import.meta.url);
writeFileSync(file, `${JSON.stringify(buildApi(createDeps(env, createLogger(env))).openapi(), null, 2)}\n`);
console.log('Wrote apps/backend/openapi.json');

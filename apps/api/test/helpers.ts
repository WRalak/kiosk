import { createApp } from '../src/app';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';

export const baseEnv = {
  KIOSK_ENV: 'development',
  MONGODB_URI: 'mongodb://localhost/unused',
  CORS_ORIGINS: 'http://localhost:3001',
  SESSION_PEPPER: 'test-pepper-'.repeat(4),
  ADMIN_SERVICE_TOKEN: 'test-service-token-'.repeat(3),
  LOG_LEVEL: 'silent',
};

export const productionEnv = {
  ...baseEnv,
  KIOSK_ENV: 'production',
  DARAJA_ENV: 'production',
  DARAJA_CONSUMER_KEY: 'x',
  DARAJA_CONSUMER_SECRET: 'x',
  DARAJA_SHORTCODE: '600000',
  DARAJA_PASSKEY: 'x',
  DARAJA_CALLBACK_BASE_URL: 'https://api.example.test',
  MPESA_CALLBACK_SECRET: 'x'.repeat(32),
  AT_API_KEY: 'x',
  AT_USERNAME: 'kiosk',
  S3_ENDPOINT: 'https://s3.example.test',
  S3_BUCKET: 'x',
  S3_ACCESS_KEY: 'x',
  S3_SECRET_KEY: 'x',
};

export function testApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({ ...baseEnv, ...overrides });
  return createApp({ env, logger: createLogger(env) });
}

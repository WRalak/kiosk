import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import * as db from '../src/db';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';
import { baseEnv, productionEnv, testApp } from './helpers';

describe('settings', () => {
  it('starts with development settings', () => expect(loadEnv(baseEnv).KIOSK_ENV).toBe('development'));

  it('starts with the example file as it comes, once its own secrets are made', () => {
    const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));
    const { SESSION_PEPPER, ADMIN_SERVICE_TOKEN } = baseEnv;
    expect(() => loadEnv({ ...example, SESSION_PEPPER, ADMIN_SERVICE_TOKEN })).not.toThrow();
  });

  it('never assumes an environment', () => {
    const { KIOSK_ENV: _, ...rest } = baseEnv;
    expect(() => loadEnv(rest)).toThrow('KIOSK_ENV');
  });

  it('starts in production only with every provider configured', () => {
    expect(() => loadEnv(productionEnv)).not.toThrow();
    for (const key of ['DARAJA_PASSKEY', 'AT_API_KEY', 'S3_BUCKET', 'DATABASE_URL', 'SESSION_PEPPER'])
      expect(() => loadEnv({ ...productionEnv, [key]: '' }), key).toThrow(key);
    expect(() => loadEnv({ ...productionEnv, DARAJA_ENV: 'sandbox' })).toThrow('DARAJA_ENV');
    const refused = {
      S3_ENDPOINT: 'http://s3.test',
      CORS_ORIGINS: 'http://localhost:3000',
      ALERT_PHONES: '',
    };
    for (const [key, value] of Object.entries(refused))
      expect(() => loadEnv({ ...productionEnv, [key]: value }), key).toThrow(
        key === 'ALERT_PHONES' ? 'ALERT_' : key,
      );
    expect(() => loadEnv({ ...productionEnv, ADMIN_SKIP_CODE: 'true' })).toThrow(/ADMIN_SKIP_CODE/);
    expect(() => loadEnv({ ...productionEnv, ADMIN_SERVICE_TOKEN: productionEnv.SESSION_PEPPER })).toThrow(
      'same as SESSION_PEPPER',
    );
  });

  it('refuses the public test code as a review login', () => {
    const REVIEW_LOGINS = JSON.stringify([{ phone: '0700000000', code: '246810', expiresAt: '2030-01-01' }]);
    expect(() => loadEnv({ ...productionEnv, REVIEW_LOGINS })).toThrow('REVIEW_LOGINS');
  });

  it('does not repeat secret values in the error', () => {
    expect(() => loadEnv({ ...baseEnv, SESSION_PEPPER: 'short-secret' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('short-secret') }),
    );
  });
});

describe('HTTP foundation', () => {
  it('reports health and readiness', async () => {
    const app = testApp();
    await request(app).get('/health').expect(200, { status: 'ok' });
    await request(app).get('/health/ready').expect(200, { status: 'ok' });
    vi.spyOn(db, 'dbReady').mockResolvedValueOnce(false);
    await request(app).get('/health/ready').expect(503, { status: 'unavailable' });
  });

  it('answers unknown routes and unreadable bodies with the standard error', async () => {
    const app = testApp();
    const missing = await request(app).get('/nope').expect(404);
    expect(missing.body.error).toMatchObject({
      code: 'NOT_FOUND',
      requestId: missing.headers['x-request-id'],
    });
    await request(app).post('/health').type('json').send('{').expect(400);
    const big = await request(app)
      .post('/health')
      .send({ x: 'a'.repeat(110_000) })
      .expect(413);
    expect(big.body.error.code).toBe('TOO_LARGE');
  });

  it('allows only listed origins', async () => {
    const app = testApp();
    const ok = await request(app).get('/health').set('Origin', 'http://localhost:3001');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3001');
    const other = await request(app).get('/health').set('Origin', 'https://evil.test');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('redacts secrets in logs', () => {
    let out = '';
    const logger = createLogger({ LOG_LEVEL: 'info' }, { write: (line) => void (out += line) });
    logger.info({ code: 'the-code', body: { pin: 'the-pin', token: 'abc-token' } }, 'x');
    expect(out).not.toMatch(/the-code|the-pin|abc-token/);
  });
});

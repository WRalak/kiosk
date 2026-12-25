import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ENV_NAMES, loadEnv, serviceStates } from '../src/env';
import { baseEnv, productionEnv } from './helpers';

const root = join(import.meta.dirname, '../../..');
const text = (path: string) => readFileSync(join(root, path), 'utf8');
const guide = text('documentation/ENVIRONMENT_SETUP.md');
const PHONE_APPS = ['customer', 'business', 'rider'];
const EXAMPLES = [
  'apps/backend/.env.example',
  'apps/admin/.env.example',
  ...PHONE_APPS.flatMap((app) => ['', '.staging', '.production'].map((k) => `apps/${app}/.env${k}.example`)),
  ...readdirSync(join(root, 'infrastructure'))
    .filter((f) => f.endsWith('.example'))
    .map((f) => `infrastructure/${f}`),
];

describe('example settings', () => {
  it('list everything the API reads', () => {
    expect(Object.keys(parseEnv(text('apps/backend/.env.example'))).sort()).toEqual([...ENV_NAMES].sort());
    for (const kind of ['staging', 'production']) {
      const names = Object.keys(parseEnv(text(`infrastructure/api.${kind}.env.example`)));
      // Set by compose.yml and the image, or only for development.
      const elsewhere = ['PORT', 'TRUST_PROXY_HOPS', 'RELEASE', 'UPLOAD_DIR', 'PUBLIC_API_URL'];
      expect([...names, ...elsewhere].sort(), kind).toEqual([...ENV_NAMES].sort());
    }
  });

  it('are all explained in the guide', () => {
    for (const file of EXAMPLES)
      for (const name of Object.keys(parseEnv(text(file))))
        expect(guide, `${name} from ${file}`).toContain(`\`${name}\``);
  });

  it('hold no secret', () => {
    const secret = /SECRET|TOKEN|PEPPER|PASS|CREDENTIAL|_KEY$|USERNAME|INITIATOR/;
    for (const file of EXAMPLES)
      for (const [name, value] of Object.entries(parseEnv(text(file))))
        if (secret.test(name)) expect(value, `${name} in ${file}`).toBe('');
  });

  it('keep server secrets out of the phone apps', () => {
    const code = (folder: string) =>
      readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => text(`${folder}/${f}`));
    const packages = [
      'api-client',
      'authentication',
      'design-tokens',
      'shared-types',
      'ui',
      'utilities',
      'validation',
    ];
    const shared = packages.flatMap((p) => code(`packages/${p}/src`));
    for (const app of PHONE_APPS) {
      const allowed = Object.keys(parseEnv(text(`apps/${app}/.env.example`)));
      expect(allowed.filter((n) => ENV_NAMES.includes(n))).toEqual([]);
      for (const source of [...shared, ...code(`apps/${app}/src`)])
        for (const [, name] of source.matchAll(/process\.env\.(\w+)/g)) expect(allowed).toContain(name);
    }
  });

  it('separate staging from production', () => {
    const of = (kind: string) => parseEnv(text(`infrastructure/api.${kind}.env.example`));
    expect(of('staging')).toMatchObject({ KIOSK_ENV: 'staging', DARAJA_ENV: 'sandbox' });
    expect(of('production')).toMatchObject({ KIOSK_ENV: 'production', DARAJA_ENV: 'production' });
  });
});

describe('checking settings', () => {
  it('refuses a database address that was only half filled in', () => {
    const db = (DATABASE_URL: string) => () => loadEnv({ ...baseEnv, DATABASE_URL });
    expect(db('mongodb+srv://me:x@c.example.net/kiosk')).toThrow('postgresql://');
    expect(db('postgresql://me:[YOUR-PASSWORD]@db.example.test/kiosk')).toThrow('placeholder');
    expect(db('postgresql://me:a/b#c@db.example.test/kiosk')).toThrow('%23');
    expect(db('postgresql://me:x@db.example.test')).toThrow('name the database');
    expect(db('postgresql://me:x@db.example.test/?sslmode=require')).toThrow('name the database');
    expect(db('postgresql://me:x@db.example.test/kiosk?sslmode=require')).not.toThrow();
    expect(db('postgres://kiosk@localhost:5462/kiosk')).not.toThrow();
  });

  it('treats an empty value as left out', () => {
    expect(loadEnv({ ...baseEnv, PORT: '', LOG_LEVEL: ' ', S3_REGION: '' })).toMatchObject({
      PORT: 8787,
      LOG_LEVEL: 'info',
      S3_REGION: 'auto',
    });
  });

  it('names what is missing from a half filled service', () => {
    expect(() => loadEnv({ ...baseEnv, AT_API_KEY: 'k' })).toThrow('AT_USERNAME: is missing');
    expect(() => loadEnv({ ...baseEnv, S3_BUCKET: 'b' })).toThrow('S3_SECRET_KEY: is missing');
    expect(() => loadEnv({ ...baseEnv, DARAJA_SHORTCODE: '174379' })).not.toThrow();
  });

  it('allows live M-Pesa only in production, where the test code is off', () => {
    for (const KIOSK_ENV of ['development', 'staging'])
      expect(() => loadEnv({ ...productionEnv, KIOSK_ENV })).toThrow('DARAJA_ENV');
  });

  it('checks addresses and numbers', () => {
    const bad = {
      PORT: '99999',
      DARAJA_SHORTCODE: '12',
      DARAJA_CALLBACK_BASE_URL: 'api.example.test',
      S3_ENDPOINT: 'ftp://x.test',
      CORS_ORIGINS: 'https://admin.example.test/path',
    };
    for (const [name, value] of Object.entries(bad))
      expect(() => loadEnv({ ...productionEnv, [name]: value }), name).toThrow(name);
    expect(loadEnv({ ...baseEnv, CORS_ORIGINS: 'http://localhost:3000/' }).CORS_ORIGINS).toEqual([
      'http://localhost:3000',
    ]);
  });

  it('reports services by name, never by value', () => {
    const states = serviceStates({ ...productionEnv, AT_USERNAME: '' });
    expect(states.map((s) => s.state)).toEqual(['set', 'set', 'set', 'part', 'set', 'off']);
    expect(states[3]!.missing).toEqual(['AT_USERNAME']);
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/check-env.ts'], {
      cwd: join(root, 'apps/backend'),
      encoding: 'utf8',
      env: { PATH: process.env.PATH, ...productionEnv, AT_API_KEY: 'very-private', AT_USERNAME: '' },
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('AT_USERNAME');
    expect(run.stdout + run.stderr).not.toMatch(/very-private|test-pepper|test-service/);
  });
});

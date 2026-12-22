import { afterEach, expect, it, vi } from 'vitest';
import config from '../app.config';

const build = (env: Record<string, string>) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return config({ config: { name: 'KIOSK', slug: 'kiosk' } } as never);
};
const live = {
  EXPO_PUBLIC_KIOSK_ENV: 'production',
  EXPO_PUBLIC_API_URL: 'https://api.example.test',
  EXPO_PUBLIC_SITE_URL: 'https://example.test',
  EXPO_PUBLIC_SUPPORT_PHONE: '0712 345 678',
  EAS_PROJECT_ID: 'id',
};
afterEach(() => vi.unstubAllEnvs());

it('needs nothing in development', () => expect(() => build({})).not.toThrow());

it('stops a build for other people that would use a developer’s server', () => {
  expect(() => build({ EXPO_PUBLIC_KIOSK_ENV: 'staging' })).toThrow('EXPO_PUBLIC_API_URL');
  expect(() => build({ ...live, EXPO_PUBLIC_API_URL: 'http://api.example.test' })).toThrow('https');
});

it('needs your own support number and, on Expo’s Android builder, the Firebase file', () => {
  expect(build(live).extra).toMatchObject({ eas: { projectId: 'id' } });
  expect(() => build({ ...live, EXPO_PUBLIC_SUPPORT_PHONE: '0800 720 000' })).toThrow('SUPPORT_PHONE');
  expect(() => build({ ...live, EAS_BUILD_PLATFORM: 'android' })).toThrow('GOOGLE_SERVICES_JSON');
  vi.unstubAllEnvs();
  const android = build({ ...live, EAS_BUILD_PLATFORM: 'android', GOOGLE_SERVICES_JSON: './g.json' }).android;
  expect(android?.googleServicesFile).toBe('./g.json');
});

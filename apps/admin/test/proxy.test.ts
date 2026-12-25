import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const KEY = 'a-made-up-key-for-this-test';
const open = async (path: string, key = '') => {
  vi.stubEnv('GOOGLE_MAPS_BROWSER_KEY', key);
  const { proxy } = await import('@/proxy');
  const headers = proxy(
    new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: 'kiosk_admin=x' } }),
  ).headers;
  return { policy: headers.get('content-security-policy')!, referrer: headers.get('referrer-policy') };
};

describe('what a page may load', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('KIOSK_ENV', 'development');
    vi.stubEnv('API_URL', 'http://localhost:8787');
    vi.stubEnv('ADMIN_SESSION_SECRET', 'x'.repeat(32));
    vi.stubEnv('ADMIN_SERVICE_TOKEN', 'y'.repeat(32));
  });
  afterEach(() => void vi.unstubAllEnvs());

  it('is nothing of Google’s without a key', async () => {
    const { policy, referrer } = await open('/live');
    expect(policy).not.toMatch(/google|gstatic/);
    expect(referrer).toBe('same-origin');
  });
  it('is Google’s map on staff pages with one, and still no script without the page’s own say', async () => {
    const { policy, referrer } = await open('/live', KEY);
    expect(policy).toContain('connect-src');
    expect(policy).toMatch(/img-src [^;]*googleapis\.com/);
    expect(policy.match(/script-src [^;]*/)![0]).toMatch(
      /^script-src 'self' 'nonce-[^']+' 'strict-dynamic'$/,
    );
    expect(policy).not.toContain(KEY);
    expect(referrer).toBe('strict-origin-when-cross-origin');
  });
  it('is nothing of Google’s on the public pages', async () => {
    expect((await open('/privacy', KEY)).policy).not.toMatch(/google|gstatic/);
  });
});

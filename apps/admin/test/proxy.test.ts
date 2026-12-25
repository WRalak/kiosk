import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { openSession, sealSession } = await import('@/lib/seal');
const SECRET = 'x'.repeat(32);
const KEY = 'a-made-up-key-for-this-test';
const open = async (path: string, key = '') => {
  vi.stubEnv('GOOGLE_MAPS_BROWSER_KEY', key);
  const { proxy } = await import('@/proxy');
  const cookie = `kiosk_admin=${sealSession('token', SECRET)}`;
  const { headers } = await proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }));
  return { policy: headers.get('content-security-policy')!, referrer: headers.get('referrer-policy') };
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('KIOSK_ENV', 'development');
  vi.stubEnv('API_URL', 'http://localhost:8787');
  vi.stubEnv('ADMIN_SESSION_SECRET', SECRET);
  vi.stubEnv('ADMIN_SERVICE_TOKEN', 'y'.repeat(32));
});
afterEach(() => void vi.unstubAllEnvs());

describe('what a page may load', () => {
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

describe('the page behind a recipient’s link', () => {
  it('opens without signing in, and is never kept or listed', async () => {
    const { proxy } = await import('@/proxy');
    const { status, headers } = await proxy(new NextRequest('http://localhost:3000/r'));
    expect(status).toBe(200);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(headers.get('location')).toBeNull();
  });
  it('opens nothing below or beside it', async () => {
    const { proxy } = await import('@/proxy');
    for (const path of ['/riders', '/reports', '/refunds'])
      expect(
        (await proxy(new NextRequest(`http://localhost:3000${path}`))).headers.get('location'),
      ).toContain('/sign-in');
  });
});

describe('the key of a sign-in', () => {
  const ago = (minutes: number) => Date.now() - minutes * 60_000;
  const visit = async (since: number, answer: Response | Error, path = '/orders', method = 'GET') => {
    const ask = vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    });
    vi.stubGlobal('fetch', ask);
    const { proxy } = await import('@/proxy');
    const request = new NextRequest(`http://localhost:3000${path}`, {
      method,
      headers: { cookie: `kiosk_admin=${sealSession('old-key', SECRET, since)}`, 'user-agent': 'Test' },
    });
    const response = await proxy(request);
    vi.unstubAllGlobals();
    return { ask, response, page: openSession(request.cookies.get('kiosk_admin')?.value, SECRET)?.token };
  };
  const fresh = () => Response.json({ token: 'new-key', expiresAt: new Date(ago(-60)).toISOString() });

  it('stays while it is young', async () => {
    const { ask, page } = await visit(ago(9), fresh());
    expect(ask).not.toHaveBeenCalled();
    expect(page).toBe('old-key');
  });
  it('is changed after ten minutes, for the browser and for the page being opened', async () => {
    const { ask, page, response } = await visit(ago(11), fresh());
    expect(ask).toHaveBeenCalledOnce();
    expect(page).toBe('new-key');
    const cookie = response.cookies.get('kiosk_admin')!;
    expect(openSession(cookie.value, SECRET)?.token).toBe('new-key');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'strict' });
  });
  it('sends the person to sign in when the API says it is over', async () => {
    const { response } = await visit(ago(11), Response.json({}, { status: 401 }));
    expect(response.headers.get('location')).toBe('http://localhost:3000/sign-in');
    expect(response.cookies.get('kiosk_admin')?.value).toBe('');
  });
  it('carries on when the API can’t be reached', async () => {
    const { page, response } = await visit(ago(11), new Error('down'));
    expect(page).toBe('old-key');
    expect(response.headers.get('location')).toBeNull();
  });
  it('isn’t needed for an invitation, and an invitation isn’t shown on another host', async () => {
    const { ask, response } = await visit(ago(11), fresh(), '/join');
    expect(ask).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    vi.resetModules();
    vi.stubEnv('ADMIN_HOST', 'admin.example.com');
    expect((await visit(ago(1), fresh(), '/join')).response.status).toBe(404);
  });
});

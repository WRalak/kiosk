import { type NextRequest, NextResponse } from 'next/server';
import { refreshAdminResponse } from '@kiosk/validation';
import { env } from './lib/env';
import { clientIp, openSession, sealSession } from './lib/seal';
import { sessionCookie } from './lib/session';

const PUBLIC = ['/about', '/privacy', '/terms', '/support-kiosk', '/delete-account', '/photo-credits', '/r'];
/** The console's own pages for people who aren't signed in yet. */
const SIGNED_OUT = ['/sign-in', '/join', '/reset', '/forgot'];
/** The API changes a key at most this often, so there is no use in asking sooner. */
const RENEW_AFTER = 10 * 60_000;

/** A new key for this sign-in, `ended` when it is over, or null to carry on with the one there is. */
async function renew(request: NextRequest, cookie: string) {
  const { ADMIN_SESSION_SECRET, ADMIN_SERVICE_TOKEN, API_URL, TRUST_PROXY_HOPS } = env();
  const session = openSession(cookie, ADMIN_SESSION_SECRET);
  if (!session) return 'ended';
  if (Date.now() - session.since < RENEW_AFTER) return null;
  const ip = clientIp(request.headers.get('x-forwarded-for'), TRUST_PROXY_HOPS);
  try {
    const res = await fetch(`${API_URL}/v1/admin/auth/refresh`, {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
      headers: {
        'X-Service-Token': ADMIN_SERVICE_TOKEN,
        Authorization: `Bearer ${session.token}`,
        'User-Agent': (request.headers.get('user-agent') ?? '').slice(0, 300),
        ...(ip && { 'X-Client-Ip': ip }),
      },
    });
    if (res.status === 401) return 'ended';
    const { token, expiresAt } = refreshAdminResponse.parse(await res.json());
    return token && expiresAt
      ? { value: sealSession(token, ADMIN_SESSION_SECRET), expires: new Date(expiresAt) }
      : null;
  } catch {
    // The key there is still works, and the page says so itself if the API can't be reached.
    return null;
  }
}

/**
 * Keeps signed-out browsers and other host names away from the console, and sets the security headers. The
 * real check is on every page and action: the API confirms the session and the role each time.
 */
export async function proxy(request: NextRequest) {
  const { ADMIN_HOST, KIOSK_ENV, API_URL, LIVE_URL, GOOGLE_MAPS_BROWSER_KEY } = env();
  const { pathname } = request.nextUrl;
  const host = (request.headers.get('host') ?? '').split(':')[0]!.toLowerCase();
  const isPublic = PUBLIC.includes(pathname);
  const elsewhere = Boolean(ADMIN_HOST) && host !== ADMIN_HOST;
  const instead =
    elsewhere && !isPublic ? { '/support': '/support-kiosk', '/': '/about' }[pathname] : undefined;
  if (elsewhere && !isPublic && !instead) return new NextResponse('Not found', { status: 404 });
  const { name, options } = sessionCookie(KIOSK_ENV);
  const cookie = request.cookies.get(name)?.value;
  const open = isPublic || Boolean(instead);
  const signedOut = SIGNED_OUT.includes(pathname);
  const toSignIn = () => NextResponse.redirect(new URL('/sign-in', request.url));
  if (!open && !cookie && !signedOut) return toSignIn();
  const renewed = !open && !signedOut && cookie ? await renew(request, cookie) : null;
  if (renewed === 'ended' && request.method === 'GET') {
    const response = toSignIn();
    response.cookies.set(name, '', { ...options, maxAge: 0 });
    return response;
  }
  // The page being asked for has to use the new key too.
  if (renewed && renewed !== 'ended') request.cookies.set(name, renewed.value);

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const live = new URL(LIVE_URL ?? API_URL).origin;
  const dev = process.env.NODE_ENV === 'development';
  // Only what Google's map needs, only on staff pages, and only with a key.
  const maps = Boolean(GOOGLE_MAPS_BROWSER_KEY) && !open;
  const google = maps ? ' https://*.googleapis.com https://*.gstatic.com' : '';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'${maps ? ' https://fonts.googleapis.com' : ''}`,
    `img-src 'self' data:${google}`,
    `font-src 'self'${maps ? ' https://fonts.gstatic.com' : ''}`,
    `connect-src 'self' ${live} ${live.replace(/^http/, 'ws')}${google}`,
    ...(maps ? ["worker-src 'self' blob:"] : []),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(KIOSK_ENV === 'production' ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = instead
    ? NextResponse.rewrite(new URL(instead, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  if (renewed && renewed !== 'ended')
    response.cookies.set(name, renewed.value, { ...options, expires: renewed.expires });
  response.headers.set('Content-Security-Policy', policy);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  // With a key Google has to see which site asks, to refuse everyone else's. It is never told the page.
  response.headers.set('Referrer-Policy', maps ? 'strict-origin-when-cross-origin' : 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (KIOSK_ENV !== 'development')
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // The page behind a recipient's private link is public, and still nobody else's to find or keep.
  if (!open || pathname === '/r') {
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|branding/|icons/).*)'],
};

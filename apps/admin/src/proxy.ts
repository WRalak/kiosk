import { type NextRequest, NextResponse } from 'next/server';
import { env } from './lib/env';

const PUBLIC = ['/about', '/privacy', '/terms', '/support-kiosk', '/delete-account'];

/**
 * Keeps signed-out browsers and other host names away from the console, and sets the security headers. The
 * real check is on every page and action: the API confirms the session and the role each time.
 */
export function proxy(request: NextRequest) {
  const { ADMIN_HOST, KIOSK_ENV, API_URL, LIVE_URL, GOOGLE_MAPS_BROWSER_KEY } = env();
  const { pathname } = request.nextUrl;
  const host = (request.headers.get('host') ?? '').split(':')[0]!.toLowerCase();
  const isPublic = PUBLIC.includes(pathname);
  const elsewhere = Boolean(ADMIN_HOST) && host !== ADMIN_HOST;
  const instead =
    elsewhere && !isPublic ? { '/support': '/support-kiosk', '/': '/about' }[pathname] : undefined;
  if (elsewhere && !isPublic && !instead) return new NextResponse('Not found', { status: 404 });
  const cookie = request.cookies.has(KIOSK_ENV === 'development' ? 'kiosk_admin' : '__Host-kiosk_admin');
  const open = isPublic || Boolean(instead);
  if (!open && !cookie && pathname !== '/sign-in')
    return NextResponse.redirect(new URL('/sign-in', request.url));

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
  response.headers.set('Content-Security-Policy', policy);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  // With a key Google has to see which site asks, to refuse everyone else's. It is never told the page.
  response.headers.set('Referrer-Policy', maps ? 'strict-origin-when-cross-origin' : 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (KIOSK_ENV !== 'development')
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!open) {
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png).*)'] };

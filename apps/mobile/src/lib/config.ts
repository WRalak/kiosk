export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '');
export { SUPPORT_PHONE } from '@kiosk/shared';
const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const PRIVACY_URL = `${SITE_URL}/privacy`;
/** Test-only controls. Off in store builds; the server refuses them in production either way. */
export const TEST_BUILD = process.env.EXPO_PUBLIC_KIOSK_ENV !== 'production';

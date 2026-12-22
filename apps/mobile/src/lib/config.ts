export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '');
export { SUPPORT_PHONE } from '@kiosk/shared';
export const PRIVACY_URL = 'https://kiosk.co.ke/privacy';
/** Test-only controls. Off in store builds; the server refuses them in production either way. */
export const TEST_BUILD = process.env.EXPO_PUBLIC_KIOSK_ENV !== 'production';

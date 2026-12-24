import { PLACEHOLDER_PHONE, type Role } from '@kiosk/shared-types';
import Constants from 'expo-constants';

/** Which of the three apps this is, from its app.json. Only a name: what someone may do is decided by the server. */
export const APP = Constants.expoConfig?.extra?.app as Role;

// Everything here is built into the app, where anyone can read it. Never put a secret in an EXPO_PUBLIC_ setting.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8787').replace(/\/$/, '');
export const SUPPORT_PHONE = process.env.EXPO_PUBLIC_SUPPORT_PHONE || PLACEHOLDER_PHONE;
const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const PRIVACY_URL = `${SITE_URL}/privacy`;
/** Test-only controls. Off in store builds; the server refuses them in production either way. */
export const TEST_BUILD = process.env.EXPO_PUBLIC_KIOSK_ENV !== 'production';

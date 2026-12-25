import { PLACEHOLDER_PHONE, type Role } from '@kiosk/shared-types';
import Constants from 'expo-constants';
import { onThisComputer } from './this-computer';

/** Which of the three apps this is, from its app.json. Only a name: what someone may do is decided by the server. */
export const APP = Constants.expoConfig?.extra?.app as Role;

// Everything here is built into the app, where anyone can read it. Never put a secret in an EXPO_PUBLIC_ setting.
/** An address the phone can open. Changes only "localhost", and only while developing. */
export const reachable = (url: string) =>
  onThisComputer(url, __DEV__ ? Constants.expoConfig?.hostUri : undefined);
export const API_URL = reachable(process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8787').replace(
  /\/$/,
  '',
);
export const SUPPORT_PHONE = process.env.EXPO_PUBLIC_SUPPORT_PHONE || PLACEHOLDER_PHONE;
const SITE_URL = reachable(process.env.EXPO_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const PHOTO_CREDITS_URL = `${SITE_URL}/photo-credits`;
/** Test-only controls. Off in store builds; the server refuses them in production either way. */
export const TEST_BUILD = process.env.EXPO_PUBLIC_KIOSK_ENV !== 'production';

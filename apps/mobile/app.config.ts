import type { ConfigContext, ExpoConfig } from 'expo/config';

/** A store build must never fall back to a developer's server, so it stops here instead. */
export default ({ config }: ConfigContext): ExpoConfig => {
  const url = process.env.EXPO_PUBLIC_API_URL ?? '';
  if (process.env.EXPO_PUBLIC_KIOSK_ENV === 'production' && !url.startsWith('https://'))
    throw new Error('EXPO_PUBLIC_API_URL must be set to an https address for a production build.');
  return config as ExpoConfig;
};

import type { ConfigContext, ExpoConfig } from 'expo/config';

/** A store build must never fall back to a developer's server, so it stops here instead. */
export default ({ config }: ConfigContext): ExpoConfig => {
  const url = process.env.EXPO_PUBLIC_API_URL ?? '';
  if (process.env.EXPO_PUBLIC_KIOSK_ENV === 'production' && !url.startsWith('https://'))
    throw new Error('EXPO_PUBLIC_API_URL must be set to an https address for a production build.');
  // Without a key the Android app draws its own simple map instead: Google's map would crash.
  const maps = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const project = process.env.EAS_PROJECT_ID;
  return {
    ...(config as ExpoConfig),
    ...(maps && {
      android: { ...config.android, config: { ...config.android?.config, googleMaps: { apiKey: maps } } },
    }),
    extra: {
      ...config.extra,
      googleMaps: Boolean(maps),
      ...(project && { eas: { projectId: project } }),
    },
  };
};

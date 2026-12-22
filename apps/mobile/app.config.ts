import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** A store build must never fall back to a developer's server, so it stops here instead. */
export default ({ config }: ConfigContext): ExpoConfig => {
  if (process.env.EXPO_PUBLIC_KIOSK_ENV === 'production') {
    for (const name of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SITE_URL'])
      if (!process.env[name]?.startsWith('https://'))
        throw new Error(`${name} must be set to an https address for a production build.`);
    // Without it, nobody gets a notification.
    if (!process.env.EAS_PROJECT_ID) throw new Error('EAS_PROJECT_ID must be set for a production build.');
    const shared = readFileSync(join(__dirname, '../../packages/shared/src/constants.ts'), 'utf8');
    if (shared.includes("SUPPORT_PHONE: string = '0800 720 000'"))
      throw new Error('Put your real support number in SUPPORT_PHONE, in packages/shared/src/constants.ts.');
  }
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

import type { ConfigContext, ExpoConfig } from 'expo/config';

const PLACEHOLDER_PHONE = '0800 720 000';

/** Names every setting that a build for other people's phones is missing, instead of using a developer's server. */
function problems(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  const kind = env.EXPO_PUBLIC_KIOSK_ENV || 'development';
  if (!['development', 'staging', 'production'].includes(kind))
    out.push('EXPO_PUBLIC_KIOSK_ENV: must be development, staging or production');
  for (const name of ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SITE_URL']) {
    const value = env[name];
    if (kind !== 'development' && !value?.startsWith('https://'))
      out.push(`${name}: must be an https address in a ${kind} build`);
    else if (value && !/^https?:\/\/[^\s/]+/.test(value)) out.push(`${name}: must be a web address`);
  }
  if (kind === 'development') return out;
  // Without these two, nobody gets a notification.
  if (!env.EAS_PROJECT_ID) out.push('EAS_PROJECT_ID: is missing');
  // A file setting that only Expo's build machine can read, so it can't be checked anywhere else.
  if (env.EAS_BUILD_PLATFORM === 'android' && !env.GOOGLE_SERVICES_JSON)
    out.push('GOOGLE_SERVICES_JSON: is missing. Android notifications need the file from Firebase');
  const phone = env.EXPO_PUBLIC_SUPPORT_PHONE;
  if (kind === 'production' && (!phone || phone === PLACEHOLDER_PHONE))
    out.push('EXPO_PUBLIC_SUPPORT_PHONE: must be your real support number');
  return out;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const wrong = problems(process.env);
  if (wrong.length) throw new Error(`The app can't be built. Fix these settings:\n  ${wrong.join('\n  ')}`);
  // Without a key the Android app draws its own simple map instead: Google's map would crash.
  const maps = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const firebase = process.env.GOOGLE_SERVICES_JSON;
  const project = process.env.EAS_PROJECT_ID;
  return {
    ...(config as ExpoConfig),
    android: {
      ...config.android,
      ...(firebase && { googleServicesFile: firebase }),
      ...(maps && { config: { ...config.android?.config, googleMaps: { apiKey: maps } } }),
    },
    extra: {
      ...config.extra,
      googleMaps: Boolean(maps),
      ...(project && { eas: { projectId: project } }),
    },
  };
};

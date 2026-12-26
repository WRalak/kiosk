// Used by each app's app.config.ts, while an app is being built. Nothing here ends up in an app.
const { execFileSync } = require('node:child_process');

const PLACEHOLDER_PHONE = '0800 720 000';
const KINDS = {
  development: { id: '.dev', name: ' (dev)' },
  staging: { id: '.staging', name: ' (staging)' },
  production: { id: '', name: '' },
};
const kindOf = (env) => env.EXPO_PUBLIC_KIOSK_ENV || 'development';

/** Names every setting that a build for other people's phones is missing, instead of using a developer's server. */
function problems(env) {
  const out = [];
  const kind = kindOf(env);
  if (!Object.hasOwn(KINDS, kind))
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

/**
 * An app's config for one build. Development and staging builds get their own name and id, so all three can sit on
 * one phone and a tester can never mistake one for the app from the store.
 */
/** Which copy of the code this is, so that a phone running an old one can be told apart. Nothing without git. */
const copy = () => {
  try {
    const say = (...args) =>
      execFileSync('git', args, {
        cwd: __dirname,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    return `${say('rev-parse', '--short=7', 'HEAD')} · ${say('log', '-1', '--format=%cs')}`;
  } catch {
    return null;
  }
};

exports.forThisBuild = (config, env) => {
  const wrong = problems(env);
  if (wrong.length)
    throw new Error(`${config.name} can't be built. Fix these settings:\n  ${wrong.join('\n  ')}`);
  const { id, name } = KINDS[kindOf(env)];
  // Without a key the Android app draws its own simple map instead: Google's map would crash.
  const maps = env.GOOGLE_MAPS_ANDROID_API_KEY;
  const firebase = env.GOOGLE_SERVICES_JSON;
  const project = env.EAS_PROJECT_ID;
  return {
    ...config,
    name: config.name + name,
    ios: { ...config.ios, bundleIdentifier: config.ios.bundleIdentifier + id },
    android: {
      ...config.android,
      package: config.android.package + id,
      ...(firebase && { googleServicesFile: firebase }),
      ...(maps && { config: { ...config.android.config, googleMaps: { apiKey: maps } } }),
    },
    extra: {
      ...config.extra,
      googleMaps: Boolean(maps),
      copy: copy(),
      ...(project && { eas: { projectId: project } }),
    },
  };
};

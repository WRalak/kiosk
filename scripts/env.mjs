/**
 * npm run env:setup               makes each missing .env from its example. It never changes a file you already have
 * npm run env:setup -- --secrets  also fills KIOSK's own empty secrets with random ones, for development
 * npm run env:check               says what is filled in, missing or wrong. It prints names, never values
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const root = join(import.meta.dirname, '..');
const PHONE_APPS = ['customer', 'business', 'rider'];
const APPS = ['backend', 'admin', ...PHONE_APPS];
// Where each app's settings were before the folders moved, so nobody has to fill them in twice.
const BEFORE = {
  backend: 'backend',
  admin: 'admin-web',
  customer: 'mobile',
  business: 'mobile',
  rider: 'mobile',
};
const file = (app) => join(root, 'apps', app, '.env');
const read = (path) => parseEnv(readFileSync(path, 'utf8'));

function setup(withSecrets) {
  for (const app of APPS) {
    const before = join(root, BEFORE[app], '.env');
    if (existsSync(file(app))) console.log(`apps/${app}/.env is already there. Left as it is.`);
    else if (existsSync(before)) {
      copyFileSync(before, file(app));
      console.log(
        `apps/${app}/.env copied from ${BEFORE[app]}/.env, which you can delete once everything works.`,
      );
    } else {
      writeFileSync(file(app), readFileSync(`${file(app)}.example`), { mode: 0o600 });
      console.log(`apps/${app}/.env made from the example.`);
    }
  }
  if (!withSecrets) return console.log('\nFill them in, then run: npm run env:check');
  const [api, admin] = [read(file('backend')), read(file('admin'))];
  if ([api, admin].some((e) => (e.KIOSK_ENV || 'development') !== 'development'))
    return console.log('\nNo secrets made: that is only for development.');
  const fresh = () => randomBytes(32).toString('hex');
  // Both programs need the same one, so a value in either is kept.
  const token = api.ADMIN_SERVICE_TOKEN || admin.ADMIN_SERVICE_TOKEN || fresh();
  const fill = (app, values) => {
    let text = readFileSync(file(app), 'utf8');
    for (const [name, value] of Object.entries(values)) {
      if (read(file(app))[name]) continue;
      const line = new RegExp(`^${name}=[ \\t]*$`, 'm');
      text = line.test(text)
        ? text.replace(line, `${name}=${value}`)
        : `${text.trimEnd()}\n${name}=${value}\n`;
      console.log(`apps/${app}/.env: made ${name}`);
    }
    writeFileSync(file(app), text);
  };
  fill('backend', { SESSION_PEPPER: fresh(), ADMIN_SERVICE_TOKEN: token });
  fill('admin', { ADMIN_SESSION_SECRET: fresh(), ADMIN_SERVICE_TOKEN: token });
}

async function check() {
  let bad = false;
  const wrong = (text) => {
    bad = true;
    console.log(`  WRONG  ${text}`);
  };
  const found = {};
  for (const app of APPS) {
    console.log(`\napps/${app}/.env`);
    if (!existsSync(file(app))) {
      wrong('there is no file. Run: npm run env:setup');
      continue;
    }
    const env = (found[app] = read(file(app)));
    const known = Object.keys(read(`${file(app)}.example`));
    if (app === 'backend') {
      const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !known.includes(k)));
      const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/check-env.ts'], {
        cwd: join(root, 'apps', app),
        env: { ...clean, ...env },
        encoding: 'utf8',
      });
      process.stdout.write(run.stdout + run.stderr);
      if (run.status) bad = true;
    } else if (app === 'admin') {
      const { envSchema } = await import('../apps/admin/src/lib/settings.ts');
      const result = envSchema.safeParse(env);
      if (result.success) console.log(`  The console can start, as ${result.data.KIOSK_ENV}.`);
      else for (const i of result.error.issues) wrong(`${i.path.join('.')}: ${i.message}`);
    } else {
      try {
        const { expo } = JSON.parse(readFileSync(join(root, 'apps', app, 'app.json'), 'utf8'));
        createRequire(import.meta.url)('@kiosk/utilities/expo').forThisBuild(expo, env);
        console.log(`  The app can be built, as ${env.EXPO_PUBLIC_KIOSK_ENV || 'development'}.`);
        for (const [name, without] of [
          ['EAS_PROJECT_ID', 'No notifications or cloud builds'],
          ['GOOGLE_SERVICES_JSON', 'No notifications on Android'],
          ['GOOGLE_MAPS_ANDROID_API_KEY', 'Android draws a simple map'],
        ])
          console.log(
            `  ${env[name] ? 'filled in   ' : 'empty       '}${name}${env[name] ? '' : `. ${without}`}`,
          );
      } catch (err) {
        wrong(err.message);
      }
    }
    const extra = Object.keys(env).filter((k) => !known.includes(k));
    if (extra.length) console.log(`  KIOSK doesn't use: ${extra.join(', ')}`);
  }

  const { backend = {}, admin = {} } = found;
  const phones = PHONE_APPS.map((app) => [app, found[app] ?? {}]);
  console.log('\nBetween them');
  const start = bad;
  bad = false;
  if (backend.ADMIN_SERVICE_TOKEN && admin.ADMIN_SERVICE_TOKEN !== backend.ADMIN_SERVICE_TOKEN)
    wrong('ADMIN_SERVICE_TOKEN must be the same in apps/backend/.env and apps/admin/.env');
  const kinds = [
    backend.KIOSK_ENV,
    admin.KIOSK_ENV,
    ...phones.map(([, e]) => e.EXPO_PUBLIC_KIOSK_ENV),
  ].filter(Boolean);
  if (new Set(kinds).size > 1) wrong('KIOSK_ENV and EXPO_PUBLIC_KIOSK_ENV must be the same everywhere');
  if (phones.some(([, e]) => (e.EXPO_PUBLIC_SUPPORT_PHONE || '') !== (admin.SUPPORT_PHONE || '')))
    wrong('SUPPORT_PHONE and EXPO_PUBLIC_SUPPORT_PHONE must be the same number everywhere');
  const projects = phones.map(([, e]) => e.EAS_PROJECT_ID).filter(Boolean);
  if (new Set(projects).size < projects.length)
    wrong('EAS_PROJECT_ID must be different in each app: run "eas init" in each folder');
  const secret = /SECRET|TOKEN|PEPPER|PASSKEY|CREDENTIAL|API_KEY|ACCESS_KEY|CONSUMER_KEY|DATABASE_URL/;
  for (const [from, env] of [
    ['backend', backend],
    ['admin', admin],
  ])
    for (const [name, value] of Object.entries(env))
      if (value && secret.test(name))
        for (const [app, theirs] of phones)
          for (const [k, v] of Object.entries(theirs))
            if (v.includes(value))
              wrong(`${k} in apps/${app}/.env holds ${name} from ${from}. Anyone could read it in the app`);
  if (!bad) console.log('  They agree.');
  bad ||= start;
  console.log(
    bad
      ? '\nFix what is marked, then run this again.'
      : '\nNothing is wrong. "Filled in" only means a value is there: it has not been tried.',
  );
  process.exitCode = bad ? 1 : 0;
}

if (process.argv[2] === 'setup') setup(process.argv.includes('--secrets'));
else await check();

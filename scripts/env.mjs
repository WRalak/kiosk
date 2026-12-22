/**
 * npm run env:setup               makes each missing .env from its example. It never changes a file you already have
 * npm run env:setup -- --secrets  also fills KIOSK's own empty secrets with random ones, for development
 * npm run env:check               says what is filled in, missing or wrong. It prints names, never values
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const root = join(import.meta.dirname, '..');
const APPS = ['backend', 'admin-web', 'mobile'];
const file = (app) => join(root, app, '.env');
const read = (path) => parseEnv(readFileSync(path, 'utf8'));

function setup(withSecrets) {
  for (const app of APPS) {
    if (existsSync(file(app))) console.log(`${app}/.env is already there. Left as it is.`);
    else {
      writeFileSync(file(app), readFileSync(`${file(app)}.example`), { mode: 0o600 });
      console.log(`${app}/.env made from the example.`);
    }
  }
  if (!withSecrets) return console.log('\nFill them in, then run: npm run env:check');
  const [api, admin] = [read(file('backend')), read(file('admin-web'))];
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
      console.log(`${app}/.env: made ${name}`);
    }
    writeFileSync(file(app), text);
  };
  fill('backend', { SESSION_PEPPER: fresh(), ADMIN_SERVICE_TOKEN: token });
  fill('admin-web', { ADMIN_SESSION_SECRET: fresh(), ADMIN_SERVICE_TOKEN: token });
}

async function check() {
  let bad = false;
  const wrong = (text) => {
    bad = true;
    console.log(`  WRONG  ${text}`);
  };
  const found = {};
  for (const app of APPS) {
    console.log(`\n${app}/.env`);
    if (!existsSync(file(app))) {
      wrong('there is no file. Run: npm run env:setup');
      continue;
    }
    const env = (found[app] = read(file(app)));
    const known = Object.keys(read(`${file(app)}.example`));
    if (app === 'backend') {
      const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !known.includes(k)));
      const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/check-env.ts'], {
        cwd: join(root, app),
        env: { ...clean, ...env },
        encoding: 'utf8',
      });
      process.stdout.write(run.stdout + run.stderr);
      if (run.status) bad = true;
    } else if (app === 'admin-web') {
      const { envSchema } = await import('../admin-web/src/lib/settings.ts');
      const result = envSchema.safeParse(env);
      if (result.success) console.log(`  The console can start, as ${result.data.KIOSK_ENV}.`);
      else for (const i of result.error.issues) wrong(`${i.path.join('.')}: ${i.message}`);
    } else {
      const before = { ...process.env };
      for (const k of known) delete process.env[k];
      Object.assign(process.env, env);
      try {
        const { default: config } = await import('../mobile/app.config.ts');
        (config.default ?? config)({ config: {} });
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
      process.env = before;
    }
    const extra = Object.keys(env).filter((k) => !known.includes(k));
    if (extra.length) console.log(`  KIOSK doesn't use: ${extra.join(', ')}`);
  }

  const { backend = {}, 'admin-web': admin = {}, mobile = {} } = found;
  console.log('\nBetween them');
  const start = bad;
  bad = false;
  if (backend.ADMIN_SERVICE_TOKEN && admin.ADMIN_SERVICE_TOKEN !== backend.ADMIN_SERVICE_TOKEN)
    wrong('ADMIN_SERVICE_TOKEN must be the same in backend/.env and admin-web/.env');
  const kinds = [backend.KIOSK_ENV, admin.KIOSK_ENV, mobile.EXPO_PUBLIC_KIOSK_ENV].filter(Boolean);
  if (new Set(kinds).size > 1) wrong('KIOSK_ENV and EXPO_PUBLIC_KIOSK_ENV must be the same everywhere');
  if ((admin.SUPPORT_PHONE || '') !== (mobile.EXPO_PUBLIC_SUPPORT_PHONE || ''))
    wrong('SUPPORT_PHONE and EXPO_PUBLIC_SUPPORT_PHONE must be the same number');
  const secret = /SECRET|TOKEN|PEPPER|PASSKEY|CREDENTIAL|API_KEY|ACCESS_KEY|CONSUMER_KEY|MONGODB_URI/;
  for (const [from, env] of [
    ['backend', backend],
    ['admin-web', admin],
  ])
    for (const [name, value] of Object.entries(env))
      if (value && secret.test(name))
        for (const [k, v] of Object.entries(mobile))
          if (v.includes(value))
            wrong(`${k} in mobile/.env holds ${name} from ${from}. Anyone could read it in the app`);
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

/**
 * node scripts/phone-check.mjs customer|business|rider
 *
 * Runs a release build on whatever Android phone or emulator adb is connected to: how fast it opens, how it
 * scrolls, its memory, and what happens with no server, a slow one, little memory and after being closed.
 * All three are checked for the basics, and the customer app for its shops, menus and basket too.
 * The app must be built with EXPO_PUBLIC_API_URL=http://10.0.2.2:8787 (an emulator's name for this computer)
 * and the API must be running on port 8788. Everything goes through a small go-between here, so the
 * connection can be made slow or cut. Pictures and numbers go to phone-check/.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

/** Seeded people, and words that only show on the page named. */
const APPS = {
  customer: {
    phone: '0712345678',
    welcome: /Start shopping/,
    signIn: /I already have an account/,
    home: /Deliver to/,
  },
  business: { phone: '0722000002', welcome: /Register or sign in/, home: /Orders today/ },
  rider: { phone: '0798551220', welcome: /Register or sign in/, home: /Go online to receive/ },
};
const which = process.argv[2];
const me = APPS[which];
if (!me) throw new Error(`Say which app: ${Object.keys(APPS).join(', ')}`);
const APP = `ke.kiosk.${which}.dev`;
const OUT = 'phone-check';
mkdirSync(OUT, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const sh = (command) => adb('shell', command);

const net = { mode: 'ok', starts: [], posts: [] };
createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks);
    if (req.url === '/v1/app-starts') net.starts.push(JSON.parse(body.toString()));
    if (req.method === 'POST') net.posts.push(req.url);
    if (net.mode === 'down') return req.socket.destroy();
    if (net.mode === 'slow') await wait(1500);
    const on = request({ port: 8788, path: req.url, method: req.method, headers: req.headers }, (from) => {
      res.writeHead(from.statusCode, from.headers);
      from.pipe(res);
    });
    on.on('error', () => req.socket.destroy());
    on.end(body);
  });
}).listen(8787, '0.0.0.0');

const results = {};
const failed = [];
const check = (name, good, detail = '') => {
  console.log(`${good ? '✓' : '✗'} ${name}${detail ? `: ${detail}` : ''}`);
  if (!good) failed.push(name);
};
const screen = () => {
  try {
    sh('uiautomator dump /sdcard/ui.xml');
    return sh('cat /sdcard/ui.xml');
  } catch {
    return '';
  }
};
async function picture(name) {
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 });
  writeFileSync(`${OUT}/${name}.png`, png);
  if (!process.env.PICTURES_IN_LOG) return;
  const { default: sharp } = await import('sharp');
  const small = await sharp(png).resize({ width: 360 }).webp({ quality: 60 }).toBuffer();
  console.log(`PICTURE ${name} ${small.toString('base64')}`);
}
async function see(text, seconds = 25) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const now = screen();
    if (text.test(now)) return now;
    await wait(300);
  }
  return null;
}
async function tap(text) {
  const xml = await see(text);
  const node = xml?.match(/<node [^>]*>/g)?.findLast((n) => text.test(n));
  const at = node
    ?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    ?.slice(1)
    .map(Number);
  if (!at) throw new Error(`Nothing to tap: ${text}`);
  sh(`input tap ${(at[0] + at[2]) >> 1} ${(at[1] + at[3]) >> 1}`);
}
const open = (path) => sh(`am start -W -a android.intent.action.VIEW -d "kiosk-${which}://${path}" ${APP}`);
const launch = () => {
  const out = sh(`am start -W -n ${APP}/.MainActivity`);
  return Number(/TotalTime: (\d+)/.exec(out)?.[1]);
};
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const memory = () => {
  const kb = /TOTAL PSS:\s+(\d+)|TOTAL\s+(\d+)/.exec(sh(`dumpsys meminfo ${APP}`));
  return Math.round(Number(kb?.[1] ?? kb?.[2]) / 1024);
};
async function scrolling(name, app = APP) {
  sh(`dumpsys gfxinfo ${app} reset`);
  for (let i = 0; i < 12; i++) sh('input swipe 300 1100 300 300 250');
  const out = sh(`dumpsys gfxinfo ${app}`);
  const n = (label) => Number(new RegExp(`${label}: (\\d+)`).exec(out)?.[1]);
  results[name] = {
    frames: n('Total frames rendered'),
    late: /Janky frames: (.*)/.exec(out)?.[1],
    middleMs: n('50th percentile'),
    p95Ms: n('95th percentile'),
  };
  console.log(name, JSON.stringify(results[name]));
}

/** The shops and the longest menu, scrolled, with one thing left in the basket. */
async function browse() {
  open('explore');
  await see(/businesses/);
  await wait(2500);
  await scrolling('scrollShops');
  const find = async (words, wanted) => {
    const res = await fetch(
      `http://127.0.0.1:8788/v1/catalog/businesses?near=39.7165,-4.0219&q=${encodeURIComponent(words)}`,
    );
    return (await res.json()).businesses.find((b) => wanted.test(b.name));
  };
  const shop = await find('Test Shop 0', /^Test Shop 0$/);
  const unseen = await find('Test Shop', /^Test Shop [1-9]/);
  open(`store/${shop.id}`);
  await see(/Bread 0-/);
  await picture('store');
  await tap(/content-desc="Add Bread 0-/);
  await see(/View basket/);
  await scrolling('scrollMenuOf400');
  results.memoryMenuMb = memory();
  await wait(3000);
  return { shop, unseen };
}

async function withoutServer(shop) {
  open(`store/${shop.id}`);
  check('opens a menu seen earlier with no server', Boolean(await see(/Bread 0-/)));
  check('keeps the basket', Boolean(await see(/View basket/)));
  check('says that prices may be out of date', Boolean(await see(/reach KIOSK/, 20)));
}

async function main() {
  const prop = (name) => sh(`getprop ${name}`).trim();
  results.phone = `${prop('ro.product.model')}, Android ${prop('ro.build.version.release')}`;
  console.log(results.phone, sh('cat /proc/meminfo').split('\n')[0]);
  sh('logcat -c');
  sh(`pm clear ${APP}`);
  // The first start after installing is always slower, so it is counted on its own.
  results.firstStartMs = launch();
  check('opens on the first pages', Boolean(await see(/Page 1 of 6/, 60)));
  for (let page = 1; page <= 6; page++) {
    if (page > 1) await tap(/content-desc="Next"/);
    // The last one has its button where the count was.
    const sign =
      page < 6 ? new RegExp(`Page ${page} of 6`) : /Get Started|Register Your Business|Join as a Rider/;
    check(`shows page ${page}`, Boolean(await see(sign)));
    await wait(600);
    await picture(`onboarding-${page}`);
  }
  sh('input keyevent 4');
  check('goes a page back with the back button', Boolean(await see(/Page 5 of 6/)));
  await tap(/text="Skip"/);
  check('skips to the welcome page', Boolean(await see(me.welcome)));
  await picture('welcome');
  sh(`am force-stop ${APP}`);
  await wait(1000);
  launch();
  check('shows the first pages only once', Boolean(await see(me.welcome, 60)));

  await tap(me.signIn ?? me.welcome);
  await see(/Phone number/);
  await tap(/class="android\.widget\.EditText"/);
  sh(`input text ${me.phone}`);
  await wait(800);
  await picture('keyboard');
  await tap(/Send code/);
  await see(/Enter the code/);
  await wait(500);
  sh('input text 246810');
  check('signs in', Boolean(await see(me.home)), net.posts.join(' '));
  await picture('signed-in');
  sh('input keyevent 4');
  await wait(500);
  open('home');
  await see(me.home);
  await wait(3000);
  await picture('home');

  net.starts.length = 0;
  const cold = [];
  for (let i = 0; i < 6; i++) {
    sh(`input keyevent 3`);
    await wait(1200);
    sh(`am force-stop ${APP}`);
    await wait(1500);
    cold.push(launch());
    await wait(6000);
  }
  results.coldFirstFrameMs = cold;
  results.coldReadyMs = net.starts.map((s) => s.startMs);
  results.coldReadyMiddleMs = middle(results.coldReadyMs.filter((n) => n !== null));
  check('stays signed in after being closed', Boolean(await see(me.home)));
  check('did not think it had crashed', !net.starts.some((s) => s.broke));
  const warm = [];
  for (let i = 0; i < 5; i++) {
    sh('input keyevent 3');
    await wait(1200);
    warm.push(launch());
    await wait(800);
  }
  results.warmMs = warm;
  results.memoryHomeMb = memory();
  console.log(JSON.stringify(results));

  const shops = which === 'customer' ? await browse() : null;

  sh(`am send-trim-memory ${APP} RUNNING_CRITICAL`);
  await wait(1000);
  check('carries on when memory runs low', sh(`pidof ${APP} || true`).trim() !== '');
  sh('input keyevent 3');
  await wait(1500);
  sh(`am kill ${APP}`);
  await wait(1000);
  check('is really closed by the phone', sh(`pidof ${APP} || true`).trim() === '');

  net.mode = 'down';
  launch();
  await wait(5000);
  if (!shops) check('opens with no server, and says so', Boolean(await see(/reach KIOSK|offline/i, 30)));
  else await withoutServer(shops.shop);
  await picture('no-server');
  net.mode = 'slow';
  if (shops) {
    open(`store/${shops.unseen.id}`);
    const number = shops.unseen.name.split(' ')[2];
    check('opens a new menu on a slow connection', Boolean(await see(new RegExp(`Add \\w+ ${number}-`), 40)));
  } else {
    open('account');
    check('carries on over a slow connection', Boolean(await see(/Log out|Language/, 40)));
  }
  net.mode = 'ok';
  await wait(4000);
  check('stops saying it once KIOSK answers', !/reach KIOSK/.test(screen()));

  // The same swipes in an app that comes with Android show how much of the time is this emulator's own drawing.
  sh('am start -W -a android.settings.SETTINGS');
  await wait(2500);
  await scrolling('scrollAndroidSettings', 'com.android.settings');
  launch();

  // A real crash, as the phone sees it.
  net.starts.length = 0;
  await wait(2500);
  sh(`am crash ${APP}`);
  await wait(2500);
  launch();
  await wait(7000);
  check(
    'reports, at the next start, that it had closed by itself',
    net.starts.some((s) => s.broke),
  );
  await picture('after-crash');

  const crashes = adb('logcat', '-b', 'crash', '-d')
    .split('\n')
    .filter((l) => l.includes('FATAL'));
  const own = crashes.length - 1;
  check('never crashed by itself', own <= 0, own > 0 ? `${own} crashes` : '');
  const log = adb('logcat', '-d');
  check(
    'writes no phone number or code to the phone’s log',
    !log.includes(me.phone.slice(1)) && !log.includes('246810'),
  );
  check('asked for a code once only', net.posts.filter((p) => p === '/v1/auth/otp').length === 1);
}

try {
  await main();
} catch (err) {
  failed.push(err.message);
  console.log('✗', err.message);
  await picture('stopped');
  writeFileSync(`${OUT}/stopped.xml`, screen());
  console.log(adb('logcat', '-b', 'crash', '-d').slice(-4000));
}
writeFileSync(`${OUT}/results.json`, JSON.stringify({ ...results, failed }, null, 2));
console.log(JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);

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
    tabs: ['Home', 'Explore', 'Orders', 'Saved', 'Account'],
    beyond: 'basket',
  },
  business: {
    phone: '0722000002',
    welcome: /Register or sign in/,
    home: /Sales today/,
    tabs: ['Dashboard', 'Orders', 'Products', 'Sales', 'More'],
    beyond: 'hours',
  },
  rider: {
    phone: '0798551220',
    welcome: /Register or sign in/,
    home: /Go online to receive/,
    tabs: ['Home', 'Deliveries', 'Earnings', 'History', 'Account'],
    beyond: 'safety',
  },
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

/** The tabs as they are on the screen now: what each says, whether it is open, and where it ends. */
const tabsShown = (xml) =>
  me.tabs.map((name) => {
    const node = xml
      .match(/<node [^>]*>/g)
      ?.findLast((n) => new RegExp(`content-desc="${name}(, [^"]*)?"`).test(n) && /clickable="true"/.test(n));
    const box = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)?.map(Number);
    return node
      ? { name, open: /selected="true"/.test(node), left: box[1], right: box[3], bottom: box[4] }
      : null;
  });
/** Where Android's own buttons or line at the bottom begin. */
const systemBar = () =>
  Number(/type=navigationBars[^\n]*?frame=\[\d+,(\d+)\]/.exec(sh('dumpsys window'))?.[1] ?? NaN);

async function tabs() {
  for (const name of me.tabs) {
    await tap(new RegExp(`content-desc="${name}(, [^"]*)?"[^>]*clickable="true"`));
    await wait(1500);
    const shown = tabsShown(screen());
    check(
      `opens ${name}`,
      shown.find((s) => s?.name === name)?.open && shown.filter((s) => s?.open).length === 1,
    );
    await picture(`tab-${name.toLowerCase()}`);
  }
  sh('input keyevent 4');
  check('back from a tab goes to the first one', Boolean(await see(me.home)));
  open(me.beyond);
  await wait(2500);
  check(
    'a page has no tabs in the way',
    tabsShown(screen()).every((s) => !s),
  );
  sh('input keyevent 4');
  check('back from a page opened by a link stays in the app', Boolean(await see(me.home)));

  const usual = sh('wm density').match(/\d+/)[0];
  const wide = Number(sh('wm size').match(/(\d+)x\d+/)[1]);
  /** Size of the words, and how many of the phone's own points across. */
  for (const [name, words, points] of [
    ['usual', 1, null],
    ['large-words', 1.3, null],
    ['small-phone', 1, 320],
    ['small-phone-large-words', 1.3, 320],
    ['large-phone', 1, 430],
  ]) {
    sh(`settings put system font_scale ${words}`);
    sh(`wm density ${points ? Math.round((wide * 160) / points) : usual}`);
    await wait(2000);
    open('home');
    await see(me.home);
    await wait(2500);
    const shown = tabsShown(screen());
    const edge = systemBar();
    check(
      `tabs are whole and clear of the phone’s own buttons: ${name}`,
      shown.every((s) => s && s.left >= 0 && s.right <= wide && s.bottom <= edge + 1),
      `they end at ${shown[0]?.bottom}, the phone’s begin at ${edge}`,
    );
    await picture(`tabs-${name}`);
  }
  sh('settings put system font_scale 1');
  sh('wm density reset');
  await wait(2000);
  open('home');
  await see(me.home);
}

/** Through the API itself, as other people on other phones. */
async function person(phone, role) {
  const call = async (method, path, body, token) => {
    const res = await fetch(`http://127.0.0.1:8788${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(out)}`);
    return out;
  };
  await call('POST', '/v1/auth/otp', { phone });
  const { token } = await call('POST', '/v1/auth/verify', { phone, code: '246810' });
  const me = (method, path, body) => call(method, path, body, token);
  if (role) await me('POST', '/v1/me/role', { role });
  return me;
}

/** A customer orders, and this phone has to make itself heard. */
async function rings() {
  sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
  open('home');
  const customer = await person('0712345678');
  const shop = await person('0722000002', 'business');
  const { id, hours } = await shop('GET', '/v1/business/me');
  if (!hours.accepting) await shop('POST', '/v1/business/reopen', { minutes: 480 });
  if (which === 'rider') {
    const rider = await person(me.phone, 'rider');
    await rider('POST', '/v1/rider/status', { status: 'online' });
    await rider('POST', '/v1/rider/location', { lng: 39.7061, lat: -4.0345 });
    // The app asks who it is once a minute.
    await wait(62_000);
  }
  const { products } = await customer('GET', `/v1/catalog/businesses/${id}/products`);
  const juice = products.find((p) => p.inStock && !p.variants.length && !p.measurements.length);
  const { addresses } = await customer('GET', '/v1/customer/addresses');
  const order = await customer('POST', '/v1/customer/orders', {
    clientKey: crypto.randomUUID(),
    businessId: id,
    items: [{ productId: juice.id, qty: Math.ceil(500 / juice.price) }],
    fulfilment: 'delivery',
    addressId: addresses[0].id,
    paymentMethod: 'cash',
  });
  if (which === 'rider')
    for (const next of [
      { status: 'accepted' },
      { status: 'preparing' },
      { status: 'ready', deliveryMode: 'kiosk_rider' },
    ])
      await shop('POST', `/v1/business/orders/${order.id}/status`, next);
  const words = which === 'rider' ? /delivery on offer/ : /new order is waiting/;
  const shown = () => {
    const mine = sh('dumpsys notification --noredact')
      .split('NotificationRecord(')
      .filter((n) => n.includes(`pkg=${APP}`));
    return mine.find((n) => words.test(n));
  };
  let heard;
  for (let i = 0; i < 20 && !heard; i++) {
    await wait(1500);
    heard = shown();
  }
  check('rings for new work while it is open', Boolean(heard));
  const channel = sh('dumpsys notification --noredact').match(/NotificationChannel\{mId='orders'[^\n]*/)?.[0];
  check('the ring has a sound and a vibration', /mVibrationEnabled=true/.test(channel ?? ''), channel);
  check(
    'shows new work on the tabs',
    new RegExp(which === 'rider' ? 'Deliveries, 1 ' : 'Orders, \\d+ new').test(screen()),
  );
  await picture('rings');
  sh('cmd statusbar expand-notifications');
  await wait(1500);
  await picture('notification');
  sh('cmd statusbar collapse');
  await wait(1000);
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
  // On most phones the first products start just below the screen.
  sh('input swipe 300 1100 300 700 400');
  await wait(1000);
  await tap(/content-desc="Add Bread 0-/);
  await see(/View basket/);
  await scrolling('scrollMenuOf400');
  results.memoryMenuMb = memory();
  await wait(3000);
  return { shop, unseen };
}

async function withoutServer(shop) {
  open(`store/${shop.id}`);
  await see(/reach KIOSK/, 20);
  sh('input swipe 300 1100 300 500 400');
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

  await tabs();
  const shops = which === 'customer' ? await browse() : null;

  sh(`am send-trim-memory ${APP} RUNNING_CRITICAL`);
  await wait(1000);
  check('carries on when memory runs low', sh(`pidof ${APP} || true`).trim() !== '');
  sh('input keyevent 3');
  await wait(1500);
  // Android only closes what it no longer counts as in use, which can take it a few seconds.
  for (let i = 0; i < 8 && sh(`pidof ${APP} || true`).trim(); i++) {
    sh(`am kill ${APP}`);
    await wait(1000);
  }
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
    await see(new RegExp(shops.unseen.name));
    sh('input swipe 300 1100 300 500 400');
    const number = shops.unseen.name.split(' ')[2];
    check('opens a new menu on a slow connection', Boolean(await see(new RegExp(`Add \\w+ ${number}-`), 40)));
  } else {
    open('account');
    check(
      'carries on over a slow connection',
      Boolean(await see(/Log out|Language|Opening hours|My details/, 40)),
    );
  }
  net.mode = 'ok';
  await wait(4000);
  check('stops saying it once KIOSK answers', !/reach KIOSK/.test(screen()));

  // The same swipes in an app that comes with Android show how much of the time is this emulator's own drawing.
  sh('am start -W -a android.settings.SETTINGS');
  await wait(2500);
  await scrolling('scrollAndroidSettings', 'com.android.settings');
  launch();

  if (!shops) await rings();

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

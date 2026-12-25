/**
 * Makes every logo, icon, splash and onboarding picture: npm run brand
 *
 * The drawings are in packages/design-tokens/src/logo.ts and in scenes.mjs. The files it makes are in Git, so nobody has to
 * run it to build an app. Needs Node 22.18 or newer.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { BRANDS, MARKS, WORDS } from '../../packages/design-tokens/src/logo.ts';
import { mark } from './kit.mjs';
import { scenes } from './scenes.mjs';

const root = join(import.meta.dirname, '../..');
const [CHARCOAL, WARM] = ['#202124', '#FFFDF7'];
/** An app's own colour, what its bag and symbol are on it, and its words for the stores. */
const APPS = {
  customer: { back: '#FF9F1C', bag: WARM, symbol: CHARCOAL, ink: CHARCOAL },
  business: { back: '#FFC928', bag: CHARCOAL, symbol: '#FFC928', ink: CHARCOAL },
  rider: { back: '#168A45', bag: WARM, symbol: '#168A45', ink: WARM },
  admin: { back: '#263B80', bag: WARM, symbol: '#263B80', ink: WARM },
};

const save = async (to, data) => {
  const file = join(root, to);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, data);
};
const svg = (w, h, body, size = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${size || `width="${w}" height="${h}"`} viewBox="0 0 ${w} ${h}">${body}</svg>`;
const at = (x, y, s, body) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;
const word = (name, x, y, s, color) => at(x, y, s, `<path fill="${color}" d="${WORDS[name].path}"/>`);
/** Without the lines behind it, a bag starts here. */
const EDGE = 60;
const alone = (brand, small) => small || !MARKS[brand].behind.length;
/** The drawing with its middle at 0. */
const middle = (brand, bag, symbol, small) =>
  at(alone(brand, small) ? -(EDGE + 370) / 2 : -185, -151, 1, mark(brand, bag, symbol, { small }));

/** The drawing, KIOSK beside it, and the app's name under that. */
const lockup = (brand, bag, symbol, ink, soft = ink) => {
  const name = BRANDS[brand].word;
  const left = alone(brand) ? EDGE : 0;
  const fit = name && Math.min(1.25, WORDS.KIOSK.width / WORDS[name].width);
  const all =
    mark(brand, bag, symbol) +
    word('KIOSK', 420, name ? 188 : 225, 1, ink) +
    (name ? word(name, 424, 274, fit, soft) : '');
  return svg(Math.ceil(420 - left + WORDS.KIOSK.width), 302, at(-left, 0, 1, all));
};
const withTagline = (bag, symbol, ink) =>
  svg(
    1045,
    302,
    mark('kiosk', bag, symbol) + word('KIOSK', 420, 176, 1, ink) + word('TAGLINE', 424, 250, 0.755, ink),
  );
const branding = async (folder, brand) => {
  const { bag, symbol } = BRANDS[brand];
  // On a dark page navy and charcoal would vanish, so there the bag is light, or in the app's own colour.
  const dark = { business: ['#FFC928', CHARCOAL], admin: [WARM, '#263B80'], rider: ['#2FB466', CHARCOAL] }[
    brand
  ] ?? [bag, symbol];
  const left = alone(brand) ? EDGE : 0;
  const cropped = (from, body) => svg(370 - from, 302, at(-from, 0, 1, body));
  // One colour, with the symbol cut out of the bag.
  const mono = (color) =>
    cropped(
      left,
      `<mask id="m"><rect width="370" height="302" fill="#000"/>${mark(brand, '#fff', '#000')}</mask><rect width="370" height="302" fill="${color}" mask="url(#m)"/>`,
    );
  await Promise.all([
    save(`${folder}/logo-light.svg`, lockup(brand, bag, symbol, CHARCOAL, '#4B5563')),
    save(`${folder}/logo-dark.svg`, lockup(brand, ...dark, WARM)),
    save(`${folder}/mark.svg`, cropped(left, mark(brand, bag, symbol))),
    save(`${folder}/mark-small.svg`, cropped(EDGE, mark(brand, bag, symbol, { small: true }))),
    save(`${folder}/mark-black.svg`, mono('#000000')),
    save(`${folder}/mark-white.svg`, mono('#FFFFFF')),
    ...(brand === 'kiosk'
      ? [
          save(`${folder}/logo-tagline-light.svg`, withTagline(bag, symbol, CHARCOAL)),
          save(`${folder}/logo-tagline-dark.svg`, withTagline(bag, symbol, WARM)),
        ]
      : []),
  ]);
};

const png = (size, body) => sharp(Buffer.from(svg(size, size, body))).png({ compressionLevel: 9 });
const fill = (color, size) => `<rect width="${size}" height="${size}" fill="${color}"/>`;
/** White or black where the drawing is, clear where it isn't, for places that choose the colour themselves. */
const cut = (brand, size, scale, color, small) =>
  `<mask id="m">${fill('#000', size)}${at(size / 2, size / 2, scale, middle(brand, '#fff', '#000', small))}</mask><rect width="${size}" height="${size}" fill="${color}" mask="url(#m)"/>`;

async function app(name) {
  const { back, bag, symbol, ink } = APPS[name];
  const folder = `apps/${name}/assets`;
  const draw = (size, scale, small) => at(size / 2, size / 2, scale, middle(name, bag, symbol, small));
  const words = WORDS[BRANDS[name].word];
  await Promise.all([
    branding(`${folder}/branding`, name),
    // Apple refuses an icon with see-through parts.
    save(
      `${folder}/icons/icon.png`,
      await png(1024, fill(back, 1024) + draw(1024, 2.05))
        .flatten({ background: back })
        .toBuffer(),
    ),
    // Android cuts these to a circle or a square: everything has to be in the middle two thirds.
    save(`${folder}/icons/adaptive-foreground.png`, await png(1024, draw(1024, 1.42)).toBuffer()),
    save(
      `${folder}/icons/adaptive-monochrome.png`,
      await png(1024, cut(name, 1024, 1.42, '#000')).toBuffer(),
    ),
    save(`${folder}/icons/notification.png`, await png(96, cut(name, 96, 0.27, '#fff', true)).toBuffer()),
    // Android shows the splash in a circle too.
    save(
      `${folder}/splash/splash.png`,
      await png(
        1024,
        at(512, 372, 1.25, middle(name, bag, symbol)) +
          word('KIOSK', 512 - (WORDS.KIOSK.width * 0.82) / 2, 720, 0.82, ink) +
          word(BRANDS[name].word, 512 - (words.width * 0.95) / 2, 796, 0.95, ink),
      ).toBuffer(),
    ),
    save(
      `apps/${name}/store/play-icon-512.png`,
      await png(512, fill(back, 512) + draw(512, 1.02))
        .flatten({ background: back })
        .toBuffer(),
    ),
    ...scenes[name].map(async (scene, i) =>
      save(
        `${folder}/onboarding/${i + 1}.webp`,
        await sharp(Buffer.from(scene))
          .resize(900, 900)
          .webp({ quality: 80, effort: 6, smartSubsample: true })
          .toBuffer(),
      ),
    ),
  ]);
  const picture = await sharp(Buffer.from(scenes[name][5])).resize(500, 500).png().toBuffer();
  await save(
    `apps/${name}/store/play-feature-1024x500.png`,
    await sharp(
      Buffer.from(
        svg(
          1024,
          500,
          `<rect width="1024" height="500" fill="${back}"/>` +
            at(alone(name) ? 32 : 56, 84, 0.46, mark(name, bag, symbol)) +
            word('KIOSK', 56, 340, 0.62, ink) +
            word(BRANDS[name].word, 58, 398, 0.92, ink),
        ),
      ),
    )
      .composite([{ input: picture, left: 524, top: 0 }])
      .flatten({ background: back })
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );
}

async function admin() {
  const { back, bag, symbol } = APPS.admin;
  const folder = 'apps/admin/public';
  const tile = (size, scale, small, round = 0) =>
    `<rect width="${size}" height="${size}" rx="${round}" fill="${back}"/>` +
    at(size / 2, size / 2, scale, middle('admin', bag, symbol, small));
  await Promise.all([
    branding(`${folder}/branding`, 'admin'),
    branding(`${folder}/branding/kiosk`, 'kiosk'),
    save(`${folder}/icons/icon-192.png`, await png(192, tile(192, 0.46, true, 40)).toBuffer()),
    save(`${folder}/icons/icon-512.png`, await png(512, tile(512, 1.23, true, 108)).toBuffer()),
    // Next.js finds the tab's icon and the iPhone's by these names.
    save('apps/admin/src/app/icon.png', await png(96, tile(96, 0.25, true, 20)).toBuffer()),
    save(
      'apps/admin/src/app/apple-icon.png',
      await png(180, tile(180, 0.42, true))
        .flatten({ background: back })
        .toBuffer(),
    ),
  ]);
}

await Promise.all([
  branding('packages/ui/assets/branding', 'kiosk'),
  ...['customer', 'business', 'rider'].map(app),
  admin(),
]);
console.log('Made the logos, icons, splashes and pictures.');

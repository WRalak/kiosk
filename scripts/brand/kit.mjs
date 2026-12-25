/** The people, shops, bikes and goods that the onboarding pictures are made of. All of it is drawn for KIOSK. */
import { BAG, BRANDS, MARKS } from '../../packages/design-tokens/src/logo.ts';

export const C = {
  charcoal: '#202124',
  white: '#FFFDF7',
  orange: '#FF9F1C',
  orangeDark: '#E87B00',
  yellow: '#FFC928',
  green: '#168A45',
  greenDark: '#0E6632',
  navy: '#263B80',
  red: '#DC3545',
  sea: '#4DB6C6',
  seaDark: '#2C93A6',
  sand: '#F2DDB4',
  coral: '#F6E9D2',
  coralDark: '#E2CDA6',
  wood: '#8A5A33',
  woodDark: '#5E3A1E',
  leaf: '#2E9E55',
  leafDark: '#1D7A3E',
  line: '#E5E7EB',
};
export const SKIN = ['#5A3825', '#75482C', '#8C5A3A', '#472C1D'];

const n = (v) => String(Math.round(v * 10) / 10);
export const g = (x, y, s, body, turn = 0) =>
  `<g transform="translate(${n(x)} ${n(y)})${turn ? ` rotate(${turn})` : ''} scale(${Array.isArray(s) ? s.join(' ') : s})">${body}</g>`;
export const rect = (x, y, w, h, fill, r = 0, more = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}" ${more}/>`;
export const circle = (x, y, r, fill, more = '') =>
  `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" ${more}/>`;
export const oval = (x, y, rx, ry, fill, more = '') =>
  `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" ${more}/>`;
export const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
export const line = (d, color, width, more = '') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
export const shadow = (x, y, rx, ry = rx / 7) => oval(x, y, rx, ry, '#000', 'opacity=".13"');

/** A logo's drawing in any two colours. It fills 370 by 302. */
export const mark = (brand, bag, symbol, { small = false } = {}) => {
  const draw = (color) => (s) => (s.stroke ? line(s.d, color, s.stroke) : path(s.d, color));
  const { behind, symbol: on, detail = [] } = MARKS[brand];
  return `<g transform="translate(-5 -18)">${[
    ...(small ? [] : behind).map(draw(bag)),
    ...BAG.map(draw(bag)),
    ...on.map(draw(symbol)),
    ...detail.map(draw(bag)),
  ].join('')}</g>`;
};

/** A printed cloth, like kitenge or kanga. The scene has to include `CLOTHS`. */
export const CLOTHS = `<defs>
<pattern id="kitenge" width="36" height="36" patternUnits="userSpaceOnUse"><rect width="36" height="36" fill="#E4572E"/><circle cx="18" cy="18" r="11" fill="#FFC928"/><circle cx="18" cy="18" r="5" fill="#263B80"/><circle r="6" fill="#263B80"/><circle cx="36" r="6" fill="#263B80"/><circle cy="36" r="6" fill="#263B80"/><circle cx="36" cy="36" r="6" fill="#263B80"/></pattern>
<pattern id="kanga" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#0F6E84"/><path d="M20 6C30 14 30 26 20 34C10 26 10 14 20 6Z" fill="#FFFDF7"/><circle cx="20" cy="20" r="4" fill="#DC3545"/></pattern>
<pattern id="leso" width="34" height="34" patternUnits="userSpaceOnUse"><rect width="34" height="34" fill="#7B2D6B"/><path d="M0 17L17 0L34 17L17 34Z" fill="#FF9F1C"/><circle cx="17" cy="17" r="5" fill="#FFFDF7"/></pattern>
<pattern id="shuka" width="30" height="30" patternUnits="userSpaceOnUse"><rect width="30" height="30" fill="#C9303E"/><path d="M0 8H30M8 0V30" stroke="#202124" stroke-width="4"/><path d="M0 21H30M21 0V30" stroke="#263B80" stroke-width="2"/></pattern>
</defs>`;

const face = (skin, { look = 0, mouth = 'smile' } = {}) =>
  oval(-13 + look, -3, 4, 5, '#1B120C') +
  oval(13 + look, -3, 4, 5, '#1B120C') +
  line(
    `M${-20 + look} -14Q${-13 + look} -18 ${-7 + look} -14M${7 + look} -14Q${13 + look} -18 ${20 + look} -14`,
    '#1B120C',
    3,
  ) +
  line(`M${look} 1L${look + 3} 8H${look - 1}`, '#00000040', 2.5) +
  (mouth === 'laugh'
    ? path(
        `M${-12 + look} 15H${12 + look}Q${10 + look} 28 ${look} 28Q${-10 + look} 28 ${-12 + look} 15Z`,
        '#FFFDF7',
      )
    : line(`M${-10 + look} 17Q${look} 26 ${10 + look} 17`, '#2A1610', 3.5));

/** A head looking at you, 80 high, with its middle at 0. */
export const head = ({ skin = SKIN[0], hair = 'fade', color = C.charcoal, beard = false, ...f }) => {
  const dark = '#17110D';
  const behind = {
    afro: circle(0, -12, 55, dark),
    bun: circle(0, -58, 22, dark) + oval(0, -10, 41, 42, dark),
    braids:
      oval(0, -8, 42, 44, dark) +
      line('M-37 0V62M-28 8V70M37 0V62M28 8V70', dark, 10) +
      line('M-37 60V64M-28 68V72M37 60V64M28 68V72', color, 11),
    hijab: path('M-50 -4C-50 -62 50 -62 50 -4C50 30 62 58 74 84H-74C-62 58 -50 30 -50 -4Z', color),
  }[hair];
  const over = {
    fade: path('M-36 -8C-40 -56 40 -56 36 -8C34 -22 28 -30 0 -30C-28 -30 -34 -22 -36 -8Z', dark),
    afro: path('M-37 -4C-44 -58 44 -58 37 -4C32 -24 20 -28 0 -26C-20 -28 -32 -24 -37 -4Z', dark),
    bun: path('M-36 -4C-38 -54 38 -54 36 -4C32 -26 14 -34 0 -34C-14 -34 -32 -26 -36 -4Z', dark),
    braids: path('M-36 -2C-38 -54 38 -54 36 -2C30 -28 10 -36 0 -38C-10 -36 -30 -28 -36 -2Z', dark),
    hijab:
      line('M-34 6C-40 -48 40 -48 34 6', color, 13) + path('M-36 22C-22 48 22 48 36 22L46 60H-46Z', color),
    wrap:
      path('M-40 -10C-60 -60 -20 -92 6 -78C44 -88 62 -48 40 -10C20 -30 -20 -30 -40 -10Z', color) +
      line('M-34 -26C-10 -52 20 -58 42 -42', '#00000022', 5),
    kofia:
      path('M-37 -16L-33 -52Q0 -62 33 -52L37 -16Q0 -30 -37 -16Z', color) +
      line('M-34 -36Q0 -48 34 -36', '#C9A24A', 4, 'stroke-dasharray="1 9"'),
    cap:
      path('M-38 -14C-40 -58 40 -58 38 -14Z', color) +
      path('M-40 -16Q0 -30 46 -14Q52 -6 44 -4Q0 -18 -40 -10Z', color) +
      line('M-38 -14Q0 -26 40 -13', '#00000030', 4),
    helmet:
      path('M-46 6C-52 -66 52 -66 46 6L36 8C36 -14 30 -24 0 -24C-30 -24 -36 -14 -36 8Z', color) +
      path('M-38 -28Q0 -44 38 -28L36 -18Q0 -32 -36 -18Z', '#202124') +
      line('M-34 10Q-26 42 0 44Q26 42 34 10', '#202124', 4),
  }[hair];
  return (
    (behind ?? '') +
    (hair === 'hijab' ? '' : circle(-35, 0, 8, skin) + circle(35, 0, 8, skin)) +
    oval(0, 0, 36, 41, skin) +
    (beard
      ? path('M-35 6C-34 46 34 46 35 6C28 20 18 12 0 12C-18 12 -28 20 -35 6Z', '#17110D') +
        path('M-12 17Q0 28 12 17Q0 21 -12 17Z', '#FFFDF7')
      : '') +
    face(skin, { ...f, mouth: beard ? 'none' : f.mouth }).replace(beard ? /<path[^>]*M-10[^>]*>/ : /$^/, '') +
    over
  );
};

/**
 * Someone standing, feet at 0 and 440 high, looking at you. An arm is where the elbow and the hand are; `front` draws it
 * over what they hold.
 */
export const person = ({
  skin = SKIN[0],
  top = C.orange,
  bottom = '#34435E',
  skirt = false,
  sleeve = 'short',
  apron,
  vest,
  left = [-78, -250, -72, -186],
  right = [78, -250, 72, -186],
  hold = '',
  shoes = '#202124',
  legs = true,
  tilt = 0,
  ...h
}) => {
  const arm = ([ex, ey, hx, hy], side) => {
    const [sx, sy] = [side * 50, -316];
    const mid = [sx + (ex - sx) * 0.75, sy + (ey - sy) * 0.75];
    return (
      line(`M${sx} ${sy}L${ex} ${ey}L${hx} ${hy}`, skin, 25) +
      circle(hx, hy, 15, skin) +
      (sleeve === 'long'
        ? line(`M${sx} ${sy}L${ex} ${ey}L${ex + (hx - ex) * 0.72} ${ey + (hy - ey) * 0.72}`, top, 31)
        : line(`M${sx} ${sy}L${mid[0]} ${mid[1]}`, top, 35))
    );
  };
  const body =
    'M-34 -344C-62 -340 -70 -326 -68 -300L-58 -176H58L68 -300C70 -326 62 -340 34 -344Q0 -330 -34 -344Z';
  return (
    (legs
      ? skirt
        ? line('M-22 -60V-14M22 -60V-14', skin, 20) +
          path('M-34 -14H-10V0H-42Q-42 -12 -34 -14ZM34 -14H10V0H42Q42 -12 34 -14Z', shoes) +
          path('M-58 -190H58L82 -36Q0 -22 -82 -36Z', bottom)
        : line('M-27 -170L-29 -18M27 -170L29 -18', bottom, 45) +
          rect(-58, -196, 116, 44, bottom, 12) +
          path('M-52 -16H-6V0H-60Q-62 -14 -52 -16ZM52 -16H6V0H60Q62 -14 52 -16Z', shoes)
      : '') +
    path('M-17 -372H17V-336Q0 -322 -17 -336Z', skin) +
    path('M-17 -356Q0 -340 17 -352V-346Q0 -330 -17 -344Z', '#00000026') +
    path(body, top) +
    (vest
      ? path(
          'M-36 -343C-62 -340 -70 -326 -68 -300L-58 -176H-8V-330ZM36 -343C62 -340 70 -326 68 -300L58 -176H8V-330Z',
          vest,
        ) + line('M-61 -232H-10M61 -232H10', '#FFFDF7', 9)
      : '') +
    (apron
      ? path('M-32 -298H32V-238C60 -232 62 -206 62 -120H-62C-62 -206 -60 -232 -32 -238Z', apron) +
        line('M-32 -298L-24 -342M32 -298L24 -342', apron, 8) +
        rect(-26, -200, 52, 34, '#00000018', 8)
      : '') +
    g(0, -396, 1, head({ skin, ...h }), tilt) +
    arm(left, -1) +
    arm(right, 1) +
    hold
  );
};

// ---------------------------------------------------------------------------------------------------------- goods

export const bread = () =>
  path('M-46 0V-40C-62 -46 -58 -78 -30 -76H30C58 -78 62 -46 46 -40V0Z', '#D98B3A') +
  path('M-38 -6V-42C-52 -48 -46 -68 -28 -68H28C46 -68 52 -48 38 -42V-6Z', '#F3BE75') +
  line('M-14 -56L-8 -46M6 -56L12 -46', '#D98B3A', 5);
export const milk = () =>
  path('M-26 0V-66L-14 -92H14L26 -66V0Z', '#FFFDF7') +
  rect(-14, -104, 28, 14, '#4D8FD8', 3) +
  path('M-26 -44Q-8 -56 8 -44T26 -46V-16H-26Z', '#4D8FD8') +
  line('M-26 -66H26', '#00000018', 3);
export const unga = (color = C.red) =>
  path('M-32 0L-34 -82Q0 -92 34 -82L32 0Z', '#FFF3D6') +
  path('M-33 -62H33L32 -24H-32Z', color) +
  line('M0 -28V-56M0 -48L-9 -56M0 -48L9 -56M0 -38L-9 -46M0 -38L9 -46', '#FFC928', 5);
export const tomato = () =>
  circle(0, -22, 23, '#DD3B2E') +
  path('M-12 -42L0 -36L12 -42L6 -32L0 -28L-6 -32Z', C.leafDark) +
  oval(-9, -27, 5, 8, '#ffffff55');
export const mango = () =>
  path('M-24 -20C-24 -46 8 -54 24 -34C34 -14 10 4 -8 0C-20 -4 -24 -10 -24 -20Z', '#F7A823') +
  path('M2 -46C16 -46 28 -34 26 -22C18 -32 10 -40 2 -46Z', '#E4572E') +
  line('M4 -46L8 -56', C.woodDark, 4);
export const avocado = () =>
  path('M0 0C-30 0 -28 -34 -10 -48C-4 -58 6 -58 12 -48C28 -32 28 0 0 0Z', '#3E6B2F') +
  oval(-8, -26, 5, 9, '#ffffff33');
export const sukuma = () =>
  ['-34', '-14', '8', '30']
    .map((a, i) =>
      g(
        0,
        0,
        1,
        path('M0 0C-30 -30 -30 -74 0 -98C30 -74 30 -30 0 0Z', i % 2 ? C.leaf : C.leafDark) +
          line('M0 0V-82M0 -34L-12 -46M0 -34L12 -46M0 -56L-10 -66M0 -56L10 -66', '#8FD19E', 3),
        Number(a),
      ),
    )
    .join('') + rect(-14, -16, 28, 14, '#E4C36A', 5);
export const pineapple = () =>
  path(
    'M0 -70C-20 -96 -30 -100 -34 -98C-24 -92 -16 -80 -12 -68M0 -70C20 -96 30 -100 34 -98C24 -92 16 -80 12 -68M-8 -68L0 -112L8 -68Z',
    C.leafDark,
  ) +
  oval(0, -36, 28, 37, '#E9A52B') +
  line('M-22 -56L20 -14M-26 -36L4 -4M-8 -70L26 -36M22 -56L-20 -14M26 -36L-4 -4M8 -70L-26 -36', '#B9741A', 3);
export const soda = (color = C.orange) =>
  path('M-15 0V-52C-15 -66 -7 -70 -7 -84H7C7 -70 15 -66 15 -52V0Q0 5 -15 0Z', color) +
  rect(-9, -96, 18, 13, C.charcoal, 3) +
  rect(-15, -46, 30, 22, '#FFFDF7');
export const eggs = () =>
  [-36, 0, 36].map((x) => oval(x, -26, 17, 22, '#F3D5B0')).join('') +
  path('M-60 -24H60L52 0H-52Z', '#A9A095') +
  line('M-18 -22V-4M18 -22V-4', '#8B8378', 4);
export const pills = () =>
  rect(-38, -56, 76, 56, '#FFFDF7', 6) +
  rect(-38, -56, 76, 18, C.green, 6) +
  path('M-7 -32H7V-24H15V-12H7V-4H-7V-12H-15V-24H-7Z', C.green);
export const gas = () =>
  path('M-30 -70C-30 -92 30 -92 30 -70V-6Q0 4 -30 -6Z', '#2C7BC0') +
  rect(-9, -100, 18, 16, '#8C8C8C', 3) +
  line('M-20 -88V-108H20V-88', '#2C7BC0', 7) +
  rect(-30, -54, 60, 16, '#FFFDF7');
export const coins = (k = 4) =>
  Array.from(
    { length: k },
    (_, i) =>
      rect(-32, -14 - i * 14, 64, 14, i % 2 ? '#F2B614' : '#FFD34D', 7) +
      line(`M-18 ${-7 - i * 14}H18`, '#C98A0055', 3),
  ).join('');
export const crate = (goods, w = 150) =>
  goods +
  path(`M${-w / 2} -34H${w / 2}L${w / 2 - 8} 20H${-w / 2 + 8}Z`, C.wood) +
  line(`M${-w / 2 + 3} -8H${w / 2 - 3}`, C.woodDark, 5) +
  rect(-w / 2, -38, w, 11, '#A9713F', 3);
/** A shopping bag with the KIOSK drawing on it, 120 high. */
export const bag = (brand = 'kiosk', bagColor, symbol) => {
  const { bag: a, symbol: b } = BRANDS[brand];
  return g(-72, -120, 0.4, mark(brand, bagColor ?? a, symbol ?? b, { small: true }));
};
export const parcel = () =>
  path('M-46 -78H46L40 0H-40Z', '#C99561') +
  path('M-46 -78H46L45 -62H-45Z', '#B07C48') +
  g(-20, -52, 0.12, mark('kiosk', C.charcoal, '#C99561', { small: true }));

// ----------------------------------------------------------------------------------------------------------- places

export const sun = (x, y, r, color = '#FFD66B') =>
  circle(x, y, r * 1.5, color, 'opacity=".35"') + circle(x, y, r, color);
export const cloud = (x, y, s, color = '#FFFFFF', opacity = 0.8) =>
  g(
    x,
    y,
    s,
    `<g opacity="${opacity}">` +
      oval(0, 0, 60, 20, color) +
      circle(-18, -14, 24, color) +
      circle(16, -20, 30, color) +
      '</g>',
  );
export const palm = (x, y, s, color = C.leaf, dark = C.leafDark) =>
  g(
    x,
    y,
    s,
    line('M0 0C-6 -90 8 -190 34 -270', '#9A6A3F', 20) +
      line('M-2 -40H8M-2 -90H10M2 -140H16M10 -190H26', '#7B5230', 5) +
      [
        [-160, 1],
        [-115, 0.92],
        [-65, 0.9],
        [-20, 1],
        [22, 1],
      ]
        .map(([a, k], i) =>
          g(
            34,
            -270,
            k,
            path('M0 0C40 -44 96 -46 138 6C96 -14 70 -6 60 8C52 -4 30 -6 0 0Z', i % 2 ? dark : color),
            a,
          ),
        )
        .join('') +
      circle(28, -262, 11, C.woodDark) +
      circle(44, -258, 11, '#7B4A25'),
  );
export const tree = (x, y, s, color = C.leaf) =>
  g(
    x,
    y,
    s,
    line('M0 0V-110M0 -70L-30 -110M0 -80L34 -120', C.woodDark, 18) +
      oval(0, -170, 105, 62, color) +
      circle(-55, -150, 48, color) +
      circle(56, -148, 50, C.leafDark) +
      circle(8, -200, 56, color),
  );

/** Striped cloth over a shop front, `w` wide, with its top at 0. */
export const awning = (w, a, b, drop = 60) => {
  const k = Math.max(4, Math.round(w / 48));
  const step = w / k;
  return (
    Array.from({ length: k }, (_, i) => {
      const [x0, x1] = [-w / 2 + i * step, -w / 2 + (i + 1) * step];
      const inset = (x) => x * 0.92;
      return path(
        `M${n(inset(x0))} 0H${n(inset(x1))}L${n(x1)} ${drop}A${n(step / 2)} ${n(step / 2.2)} 0 0 1 ${n(x0)} ${drop}Z`,
        i % 2 ? b : a,
      );
    }).join('') + path(`M${n(-w * 0.46)} 0H${n(w * 0.46)}V9H${n(-w * 0.46)}Z`, '#00000020')
  );
};
/** A neighbourhood duka: open counter, full shelves. Feet at 0. */
export const duka = ({
  w = 330,
  h = 330,
  wall = '#2F9E8F',
  dark = '#237A6E',
  a = C.orange,
  b = C.white,
  sign = 'business',
  counter = true,
}) =>
  rect(-w / 2, -h, w, h, wall, 6) +
  rect(-w / 2 - 10, -h - 14, w + 20, 22, '#8E9AA0', 5) +
  // Its sign carries only the drawing, so no language is needed.
  rect(-w / 2 + 20, -h + 18, w - 40, 58, C.white, 8) +
  g(-24, -h + 27, 0.13, mark(sign, C.charcoal, C.white, { small: true })) +
  rect(-w / 2 + 38, -h + 42, w / 2 - 88, 10, '#00000022', 5) +
  rect(50, -h + 42, w / 2 - 88, 10, '#00000022', 5) +
  rect(-w / 2 + 22, -h + 104, w - 44, h - 214, '#3A2A20') +
  line(`M${-w / 2 + 24} ${-h + 166}H${w / 2 - 24}`, C.wood, 8) +
  Array.from({ length: Math.floor((w - 60) / 42) }, (_, i) =>
    g(
      -w / 2 + 46 + i * 42,
      -h + 162,
      0.46,
      [milk, () => unga(), () => soda(C.red), bread, () => soda(C.green), () => unga(C.navy), pills][i % 7](),
    ),
  ).join('') +
  g(0, -h + 82, 1, awning(w + 24, a, b, 42)) +
  (counter
    ? rect(-w / 2 + 4, -112, w - 8, 16, '#A9713F', 4) +
      rect(-w / 2 + 12, -96, w - 24, 96, dark) +
      line(`M${-w / 2 + 40} -48H${w / 2 - 40}`, '#00000022', 6)
    : '');

/** A house of the old coast: white coral, a carved door, a wooden balcony. */
export const coastHouse = ({ w = 220, h = 380, wall = C.coral, door = true }) =>
  rect(-w / 2, -h, w, h, wall) +
  Array.from({ length: Math.floor(w / 36) }, (_, i) =>
    rect(-w / 2 + 6 + i * 36, -h - 16, 22, 18, wall, 3),
  ).join('') +
  rect(-w / 2, -h, w, 10, C.coralDark) +
  [-1, 1]
    .map(
      (k) =>
        path(`M${k * w * 0.24 - 24} ${-h * 0.62}V${-h * 0.76}a24 24 0 0 1 48 0V${-h * 0.62}Z`, '#6B4427') +
        line(`M${k * w * 0.24} ${-h * 0.62}V${-h * 0.82}`, wall, 4),
    )
    .join('') +
  rect(-w / 2 - 6, -h * 0.62, w + 12, 12, C.woodDark, 3) +
  rect(-w / 2, -h * 0.62 + 12, w, 36, '#00000014') +
  line(
    Array.from(
      { length: Math.floor(w / 16) },
      (_, i) => `M${-w / 2 + 8 + i * 16} ${-h * 0.62}V${-h * 0.62 + 34}`,
    ).join(''),
    C.wood,
    5,
  ) +
  rect(-w / 2 - 6, -h * 0.62 + 34, w + 12, 9, C.woodDark, 3) +
  (door ? carvedDoor(0.72) : '');
export const carvedDoor = (s = 1) =>
  g(
    0,
    0,
    s,
    path('M-66 0V-170A66 66 0 0 1 66 -170V0Z', C.woodDark) +
      path('M-52 0V-166A52 52 0 0 1 52 -166V0Z', C.wood) +
      path('M-52 -166A52 52 0 0 1 52 -166Z', '#A9713F') +
      line('M0 -166L-36 -200M0 -166V-214M0 -166L36 -200', C.woodDark, 5) +
      line('M0 0V-166', C.woodDark, 8) +
      [-26, 26].map((x) => [-134, -96, -58, -20].map((y) => circle(x, y, 6, '#E3B23C')).join('')).join(''),
  );
export const mosque = (x, y, s, color = '#FFFDF7', dark = '#E9E0CB') =>
  g(
    x,
    y,
    s,
    rect(-90, -120, 180, 120, color) +
      path('M-60 -120C-70 -190 -20 -200 0 -232C20 -200 70 -190 60 -120Z', C.seaDark) +
      line('M0 -232V-250', '#E3B23C', 6) +
      rect(108, -260, 38, 260, color) +
      rect(100, -206, 54, 14, dark, 4) +
      path('M106 -260L127 -304L148 -260Z', C.seaDark) +
      [-52, 0, 52].map((k) => path(`M${k - 16} 0V-52a16 16 0 0 1 32 0V0Z`, dark)).join(''),
  );
export const dhow = (x, y, s) =>
  g(
    x,
    y,
    s,
    path('M-80 0H86L60 30H-54Z', C.woodDark) +
      line('M0 0V-150', C.wood, 7) +
      path('M8 -160C70 -120 92 -60 90 -14H-46C-20 -60 2 -110 8 -160Z', C.white),
  );
export const flats = (x, y, s, color, windows = '#FFFFFF66') =>
  g(
    x,
    y,
    s,
    rect(-70, -360, 140, 360, color, 4) +
      [0, 1, 2, 3, 4]
        .map((r) => [-42, 0, 42].map((c) => rect(c - 13, -330 + r * 62, 26, 32, windows, 3)).join(''))
        .join(''),
  );

// ------------------------------------------------------------------------------------------------ bikes and riders

const wheel = (x, r = 54) =>
  circle(x, -r, r, '#1B1C1E') +
  circle(x, -r, r - 13, '#5B6068') +
  circle(x, -r, r - 19, '#CDD2D8') +
  line(`M${x - r + 20} ${-r}H${x + r - 20}M${x} ${-2 * r + 20}V-20`, '#5B6068', 4) +
  circle(x, -r, 9, '#1B1C1E');
/**
 * A boda boda going right, wheels at 0, about 420 wide, with its rider. `box` is the colour of the box behind them.
 */
export const boda = ({ color = C.green, box = C.green, boxMark = C.white, rider = null, light = false }) => {
  const r = rider && { skin: SKIN[1], top: C.orange, bottom: '#34435E', helmet: C.yellow, ...rider };
  return (
    shadow(0, 2, 210) +
    (light ? path('M196 -152L460 -196V-60Z', '#FFF2B0', 'opacity=".55"') : '') +
    wheel(-128) +
    wheel(142) +
    // Fork, frame, exhaust and engine.
    line('M96 -196L142 -54', '#8B9098', 13) +
    line('M-128 -54L-58 -120H50', '#2B2D31', 13) +
    line('M-150 -40H-40L6 -60', '#B7BCC4', 15) +
    rect(-34, -118, 78, 66, '#6C727B', 12) +
    line('M-24 -100H34M-24 -84H34M-24 -68H34', '#454A52', 5) +
    path('M-26 -164C4 -192 76 -190 100 -168L82 -126H-20Z', color) +
    path(
      'M-10 -158C16 -172 52 -172 76 -160',
      'none',
      `stroke="${C.white}" stroke-width="6" stroke-linecap="round"`,
    ) +
    path('M-168 -146C-150 -170 -60 -170 -20 -152V-134H-150Z', '#1B1C1E') +
    path('M-192 -112C-180 -148 -90 -148 -72 -110L-84 -106C-104 -124 -156 -126 -180 -104Z', color) +
    path('M96 -112C116 -132 168 -132 192 -100L180 -96C162 -112 128 -112 104 -100Z', color) +
    line('M96 -196L84 -236L60 -242', '#2B2D31', 12) +
    circle(116, -182, 21, '#2B2D31') +
    circle(122, -182, 14, '#FFF2B0') +
    // The box.
    (box
      ? rect(-206, -290, 118, 122, box, 12) +
        rect(-206, -290, 118, 24, '#00000022', 10) +
        g(-178, -254, 0.17, mark('kiosk', boxMark, box, { small: true }))
      : '') +
    (r
      ? // Far arm, body, leg, near arm, head.
        line('M-10 -306L44 -272L70 -244', r.skin, 24) +
        path('M-74 -152C-80 -230 -66 -320 -22 -334C18 -340 34 -310 22 -270L2 -150Z', r.top) +
        (r.vest
          ? path('M-60 -152C-66 -230 -54 -310 -18 -330L6 -152Z', r.vest) +
            line('M-62 -226L10 -218', C.white, 11)
          : '') +
        line('M-30 -160L56 -150L28 -72', r.bottom, 46) +
        path('M10 -66L58 -62Q76 -52 72 -42H4Z', '#202124') +
        line('M-16 -308L36 -244', r.top, 36) +
        line('M36 -246L70 -238', r.skin, 24) +
        circle(72, -240, 14, '#202124') +
        path('M-30 -356H6V-324Q-12 -316 -30 -330Z', r.skin) +
        g(
          -4,
          -384,
          1,
          oval(4, 2, 34, 40, r.skin) +
            oval(24, -2, 4, 5.5, '#1B120C') +
            line('M16 -14Q24 -18 32 -13', '#1B120C', 3) +
            path('M36 2Q46 10 37 14Z', r.skin) +
            line('M16 20Q26 25 32 18', '#2A1610', 3.5) +
            path('M42 -14C40 -70 -50 -76 -50 -8C-50 8 -46 22 -38 28L-18 26C-18 6 -10 -14 42 -14Z', r.helmet) +
            path('M42 -14C42 -28 38 -38 32 -44L58 -30Q62 -18 56 -13Z', '#202124') +
            line('M-18 18L4 42', '#202124', 5),
        )
      : '')
  );
};
export const bicycle = ({ color = C.navy }) =>
  shadow(0, 2, 130) +
  [-82, 82]
    .map(
      (x) =>
        `<circle cx="${x}" cy="-48" r="44" fill="none" stroke="#1B1C1E" stroke-width="9"/>` +
        line(`M${x - 40} -48H${x + 40}M${x} -88V-8`, '#9AA0A8', 2.5),
    )
    .join('') +
  line('M-82 -48L-30 -120H50L-8 -48H-82M-30 -120L-8 -48M50 -120L82 -48', color, 9) +
  line('M50 -120L44 -146H68M-30 -120V-138M-46 -140H-14', '#1B1C1E', 9);

// --------------------------------------------------------------------------------------------------------- screens

/** A phone, 260 by 500, with its middle at 0. What is on it is drawn from its top left corner, 236 by 476. */
export const phone = (screen, back = C.white) =>
  rect(-130, -250, 260, 500, '#17181A', 40) +
  rect(-118, -238, 236, 476, back, 30) +
  g(-118, -238, 1, screen) +
  rect(-34, -230, 68, 13, '#17181A', 7);
export const pin = (color = C.orange, inside = C.white, body = '') =>
  path('M0 0C-20 -32 -54 -58 -54 -100a54 54 0 0 1 108 0C54 -58 20 -32 0 0Z', color) +
  circle(0, -100, 34, inside) +
  g(0, -100, 1, body);
export const tick = (r = 40, color = C.green) =>
  circle(0, 0, r, color) +
  line(`M${-r * 0.42} ${r * 0.02}L${-r * 0.1} ${r * 0.34}L${r * 0.45} ${-r * 0.32}`, C.white, r * 0.2);
export const houseIcon = (color = C.charcoal, s = 1) =>
  g(0, 0, s, path('M0 -22L24 0H16V20H-16V0H-24Z', color));
export const shopIcon = (color = C.charcoal, s = 1) =>
  g(
    0,
    0,
    s,
    path('M-18 -20H18L24 -4a6 6 0 0 1 -12 0a6 6 0 0 1 -12 0a6 6 0 0 1 -12 0a6 6 0 0 1 -12 0Z', color) +
      path('M-18 6H18V20H-18Z', color),
  );
/** Streets seen from above, to be cut to a shape by whoever uses it. */
export const streets = (w, h) =>
  rect(0, 0, w, h, '#EAF1E4') +
  path(`M${w * 0.62} 0C${w * 0.7} ${h * 0.2} ${w * 0.86} ${h * 0.25} ${w} ${h * 0.3}V0Z`, '#A9DCE6') +
  rect(w * 0.06, h * 0.56, w * 0.24, h * 0.2, '#BFE3C4', 14) +
  line(
    `M0 ${h * 0.24}L${w} ${h * 0.5}M${w * 0.2} 0L${w * 0.42} ${h}M0 ${h * 0.84}L${w} ${h * 0.7}M${w * 0.72} ${h * 0.1}V${h}`,
    '#FFFFFF',
    w * 0.055,
  ) +
  line(`M0 ${h * 0.5}L${w * 0.34} ${h * 0.58}M${w * 0.5} ${h * 0.36}L${w * 0.6} ${h}`, '#FFFFFF', w * 0.028);

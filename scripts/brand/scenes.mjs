/** The onboarding pictures, 1000 by 1000. What matters stays in the middle 860, because phones cut the edges. */
import * as k from './kit.mjs';

const {
  C,
  SKIN,
  bag,
  boda,
  circle,
  cloud,
  coins,
  crate,
  duka,
  g,
  line,
  mark,
  palm,
  path,
  person,
  phone,
  pin,
  rect,
  shadow,
  sun,
  tick,
} = k;
const scene = (sky, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">${k.CLOTHS}<rect width="1000" height="1000" fill="${sky}"/>${body}</svg>`;
const clip = (id, shape, body) =>
  `<clipPath id="${id}">${shape}</clipPath><g clip-path="url(#${id})">${body}</g>`;
const fruit = (list, step = 40) =>
  list.map((x, i) => g((i - (list.length - 1) / 2) * step, -26 - (i % 2) * 8, 1, x)).join('');

// --------------------------------------------------------------------------------- customers: warm mornings by the sea
const WARM = '#FFE7C2';
const morning = (ground = '#F3CE93') =>
  sun(770, 210, 74) +
  cloud(210, 170, 1.2) +
  cloud(560, 120, 0.8) +
  rect(0, 520, 1000, 120, C.sea) +
  rect(0, 520, 1000, 10, '#BFE9EE') +
  rect(0, 610, 1000, 390, ground);

const amina = {
  skin: SKIN[2],
  hair: 'hijab',
  color: '#D6456B',
  top: '#F7C6B3',
  bottom: 'url(#kanga)',
  skirt: true,
  sleeve: 'long',
};
const otieno = { skin: SKIN[0], hair: 'fade', top: C.navy, bottom: '#C9A06B', beard: true };
const wanjiku = {
  skin: SKIN[1],
  hair: 'wrap',
  color: 'url(#kitenge)',
  top: C.yellow,
  bottom: 'url(#kitenge)',
  skirt: true,
};
const juma = {
  skin: SKIN[3],
  hair: 'kofia',
  color: C.white,
  top: '#EFE6D2',
  bottom: '#7A6A55',
  sleeve: 'long',
};

const customer = [
  // Everything around you
  scene(
    WARM,
    morning() +
      k.dhow(420, 545, 0.55) +
      palm(80, 660, 1.25) +
      g(205, 700, 0.95, k.coastHouse({ w: 230, h: 430 })) +
      g(
        810,
        700,
        1,
        duka({ w: 330, h: 370, wall: '#5C9DD6', dark: '#3F7DB4', a: C.red, b: C.white, sign: 'kiosk' }),
      ) +
      g(515, 712, 1.02, duka({ w: 330, h: 370, wall: '#2F9E8F', a: C.orange, b: C.white, sign: 'kiosk' })) +
      rect(0, 700, 1000, 300, '#E9BC7B') +
      path('M0 760Q500 720 1000 760V1000H0Z', '#D9A661') +
      shadow(205, 762, 100) +
      g(200, 762, 1, crate(fruit([k.mango(), k.mango(), k.avocado(), k.mango()], 34))) +
      g(845, 768, 1, crate(g(-32, -26, 0.8, k.sukuma()) + g(30, -26, 0.8, k.sukuma()))) +
      shadow(430, 948, 100) +
      g(
        430,
        946,
        1.02,
        person({
          ...amina,
          left: [-84, -262, -104, -200],
          right: [90, -258, 104, -312],
          hold:
            g(-108, -84, 0.9, bag()) +
            g(
              110,
              -344,
              0.22,
              phone(
                rect(20, 50, 196, 130, C.orange, 14) +
                  rect(20, 200, 90, 90, '#FFD9A3', 12) +
                  rect(126, 200, 90, 90, '#CDE9D5', 12),
              ),
              8,
            ),
        }),
      ) +
      shadow(690, 906, 84) +
      g(
        690,
        904,
        0.86,
        person({ ...otieno, right: [82, -262, 104, -340], left: [-80, -250, -74, -186], mouth: 'laugh' }),
      ) +
      g(515, 318, 0.86, pin(C.orange, C.white, k.shopIcon(C.charcoal, 0.95))) +
      g(205, 268, 0.86, pin(C.green, C.white, path('M-7 -20H7V-7H20V7H7V20H-7V7H-20V-7H-7Z', C.green))) +
      g(
        812,
        306,
        0.86,
        pin(
          C.red,
          C.white,
          path('M-20 -2H20A20 20 0 0 1 -20 -2Z', C.red) + line('M-8 -10V-16M4 -10V-18', C.red, 4),
        ),
      ),
  ),
  // Shop your way
  scene(
    WARM,
    circle(500, 470, 390, '#FFD594') +
      palm(910, 900, 1.5, '#F2B65A', '#E8A545') +
      palm(20, 900, 1.3, '#F2B65A', '#E8A545') +
      rect(0, 850, 1000, 150, '#F3CE93') +
      shadow(480, 900, 330) +
      g(
        470,
        480,
        1.46,
        phone(
          rect(16, 34, 204, 34, '#F1ECE0', 17) +
            circle(36, 51, 7, 'none', `stroke="${C.charcoal}" stroke-width="3"`) +
            rect(54, 47, 90, 8, '#00000022', 4) +
            [
              [k.bread(), '#FFE7C2', 0.62],
              [k.milk(), '#DCEBFA', 0.62],
              [g(0, 6, 1.4, k.tomato()), '#FBE0DC', 0.8],
              [k.sukuma(), '#DDF3E6', 0.62],
              [k.eggs(), '#F1ECE0', 0.66],
              [k.pineapple(), '#FFF1C4', 0.6],
            ]
              .map(([what, back, s], i) =>
                g(
                  16 + (i % 2) * 106,
                  82 + Math.floor(i / 2) * 128,
                  1,
                  rect(0, 0, 98, 118, back, 16) +
                    g(49, 72, s, what) +
                    rect(10, 86, 42, 7, '#00000040', 3) +
                    rect(10, 98, 28, 8, C.charcoal, 4) +
                    circle(80, 98, 12, C.orange) +
                    line('M80 92V104M74 98H86', C.charcoal, 3.5),
                ),
              )
              .join(''),
        ),
        -5,
      ) +
      g(
        735,
        900,
        1.5,
        g(-66, -100, 0.95, k.pineapple()) +
          g(-20, -104, 0.95, k.milk()) +
          g(26, -98, 1, k.soda(C.red)) +
          g(72, -96, 0.95, k.sukuma(), 12) +
          line('M-104 -110C-90 -230 90 -230 104 -110', C.wood, 13) +
          path('M-118 -112H118L96 0H-96Z', '#C98B4B') +
          line('M-112 -84H112M-106 -56H106M-100 -28H100', '#A86F35', 7) +
          line('M-70 -110L-62 0M-24 -110L-21 0M24 -110L21 0M70 -110L62 0', '#A86F35', 5) +
          rect(-124, -124, 248, 20, '#B57A3E', 10),
      ) +
      g(210, 770, 1, circle(0, 0, 54, C.white) + g(0, 24, 0.62, k.bread())) +
      g(765, 330, 1, circle(0, 0, 62, C.white) + g(0, 24, 1, k.mango())) +
      g(190, 330, 1, circle(0, 0, 58, C.white) + circle(0, 0, 48, '#DDF3E6') + g(0, 20, 0.7, k.pills())),
  ),
  // Delivered to your door
  scene(
    WARM,
    sun(170, 200, 66) +
      cloud(420, 150, 1) +
      k.mosque(210, 640, 0.95) +
      palm(60, 700, 1.1) +
      rect(0, 640, 1000, 360, '#F3CE93') +
      path('M0 1000V850Q300 800 620 850H1000V1000Z', '#E2B26C') +
      g(705, 860, 1.5, k.coastHouse({ w: 350, h: 470, door: false }) + k.carvedDoor(1.16)) +
      rect(560, 856, 290, 20, '#CDB48A', 6) +
      g(905, 872, 1, rect(-30, -56, 60, 56, '#C1552F', 8) + g(0, -52, 1, k.sukuma())) +
      shadow(690, 892, 100) +
      g(
        700,
        890,
        1.02,
        person({ ...wanjiku, left: [-88, -270, -128, -262], right: [80, -246, 40, -218], mouth: 'laugh' }),
      ) +
      shadow(395, 922, 100) +
      g(
        392,
        920,
        1.04,
        person({
          skin: SKIN[3],
          hair: 'helmet',
          color: C.orange,
          top: C.charcoal,
          vest: C.orange,
          bottom: '#34435E',
          left: [-84, -256, -60, -200],
          right: [92, -270, 142, -262],
          hold: g(170, -176, 1.05, bag('kiosk', C.charcoal, C.orange)),
        }),
      ) +
      g(705, 330, 1.2, pin(C.orange, C.white, k.houseIcon(C.charcoal, 1.1))) +
      `<g opacity=".55">${line('M210 330C330 230 470 210 610 262', C.orangeDark, 8, 'stroke-dasharray="2 22"')}</g>` +
      g(210, 390, 0.62, pin(C.green, C.white, k.shopIcon(C.green, 1))),
  ),
  // Pay your way
  scene(
    WARM,
    circle(500, 480, 380, '#FFD594') +
      cloud(170, 190, 1) +
      cloud(850, 260, 0.9) +
      g(
        250,
        380,
        1.25,
        rect(-130, -82, 260, 164, C.navy, 20) +
          rect(-130, -48, 260, 34, '#16224D') +
          rect(-108, 14, 46, 34, '#FFD34D', 7) +
          line('M-40 36H20M40 36H90', '#ffffff88', 9),
        -14,
      ) +
      g(
        770,
        560,
        1.25,
        rect(-140, -74, 280, 148, C.green, 14) +
          rect(-126, -60, 252, 120, 'none', 8, 'stroke="#ffffff88" stroke-width="5"') +
          circle(0, 0, 38, '#ffffff44') +
          mark0(0, 0, 0.15, C.white, C.green),
        12,
      ) +
      g(840, 800, 1.35, coins(5)) +
      g(720, 836, 1.35, coins(3)) +
      // A hand holding the phone.
      path('M400 1000C402 930 396 880 372 838L372 740H650L650 838C640 880 640 930 644 1000Z', SKIN[1]) +
      path('M372 1000L380 930H664L672 1000Z', 'url(#kitenge)') +
      g(
        510,
        500,
        1.28,
        phone(
          rect(0, 0, 236, 476, C.white, 30) +
            rect(0, 0, 236, 176, C.orange, 30) +
            rect(0, 120, 236, 56, C.orange) +
            g(118, 116, 1.25, tick(44, C.green)) +
            rect(48, 200, 140, 14, C.charcoal, 7) +
            rect(74, 224, 88, 9, '#00000030', 5) +
            [C.green, C.red, C.navy, C.yellow]
              .map((c, i) =>
                g(
                  20,
                  252 + i * 50,
                  1,
                  rect(0, 0, 196, 42, i ? '#F4F2EA' : '#DDF3E6', 12) +
                    rect(10, 9, 24, 24, c, 7) +
                    rect(46, 17, 78 - i * 8, 8, '#00000045', 4) +
                    `<circle cx="176" cy="21" r="8" fill="${i ? '#fff' : C.green}" stroke="${i ? '#B9BDC4' : C.green}" stroke-width="3"/>`,
                ),
              )
              .join(''),
        ),
        4,
      ) +
      line('M352 640C326 660 322 690 340 712', SKIN[1], 44) +
      line(
        'M676 560C700 566 712 586 700 606M672 640C700 644 714 664 700 686M664 716C692 720 702 742 688 760',
        SKIN[1],
        42,
      ),
  ),
  // Track your order
  scene(
    WARM,
    g(
      500,
      500,
      1,
      `<g transform="translate(-430 -390) skewX(-4)">${clip('map1', '<rect width="900" height="640" rx="60"/>', k.streets(900, 640))}</g>`,
    ) +
      line('M215 560C225 612 262 622 330 622H650C800 622 770 470 770 330', C.charcoal, 22) +
      line('M215 560C225 612 262 622 330 622H560', C.orange, 13) +
      line('M590 622H650C800 622 770 470 770 330', C.white, 7, 'stroke-dasharray="2 20"') +
      g(215, 560, 1.15, pin(C.green, C.white, k.shopIcon(C.green, 1.1))) +
      g(775, 332, 1.3, pin(C.orange, C.white, k.houseIcon(C.charcoal, 1.15))) +
      g(
        500,
        610,
        0.98,
        boda({
          color: C.orange,
          box: C.orange,
          boxMark: C.charcoal,
          rider: { top: C.charcoal, vest: C.orange, helmet: C.orange },
        }),
      ) +
      rect(110, 730, 780, 170, C.white, 36) +
      line('M210 806H790', '#E5E7EB', 14) +
      line('M210 806H600', C.green, 14) +
      [210, 403, 596].map((x) => g(x, 806, 0.72, tick(40))).join('') +
      circle(790, 806, 28, '#E5E7EB') +
      g(790, 806, 0.7, k.houseIcon(C.charcoal)) +
      [210, 403, 596, 790].map((x) => rect(x - 44, 856, 88, 11, '#00000022', 6)).join(''),
  ),
  // Your neighbourhood
  scene(
    WARM,
    morning('#F3CE93') +
      k.dhow(130, 545, 0.6) +
      k.mosque(215, 690, 0.82) +
      k.flats(700, 700, 0.95, '#E98F6B') +
      k.flats(840, 700, 0.8, '#7FB6B0') +
      palm(930, 720, 1.2) +
      palm(410, 700, 0.9) +
      path('M0 1000V720Q500 660 1000 720V1000Z', '#E2B26C') +
      shadow(505, 846, 270) +
      g(275, 420, 1.36, mark('kiosk', C.orange, C.white, { small: false })) +
      shadow(235, 930, 90) +
      g(235, 928, 0.92, person({ ...juma, left: [-82, -262, -110, -344], right: [80, -250, 72, -186] })) +
      shadow(770, 930, 90) +
      g(
        770,
        928,
        0.92,
        person({
          ...wanjiku,
          left: [-82, -256, -60, -204],
          right: [86, -262, 112, -350],
          mouth: 'laugh',
          hold: g(-66, -88, 0.8, bag('kiosk', C.charcoal, C.orange)),
        }),
      ) +
      shadow(410, 960, 80) +
      g(410, 958, 0.78, person({ ...amina, left: [-80, -250, -72, -190], right: [80, -250, 72, -190] })) +
      shadow(602, 962, 66) +
      g(
        602,
        960,
        0.62,
        person({
          skin: SKIN[0],
          hair: 'afro',
          top: C.green,
          bottom: C.navy,
          left: [-86, -266, -112, -352],
          right: [86, -266, 112, -352],
          mouth: 'laugh',
        }),
      ),
  ),
];
function mark0(x, y, s, a, b, brand = 'kiosk') {
  return g(x - 185 * s, y - 151 * s, s, mark(brand, a, b, { small: true }));
}

// ------------------------------------------------------------------------------- businesses: bold yellow, shop floors
const YELLOW = '#FFC928';
const shop = (floor = '#E3A900') => rect(0, 760, 1000, 240, floor) + rect(0, 760, 1000, 12, '#00000014');
const shelf = (x, y, w, goods) =>
  goods.map((it, i) => g(x + (w / goods.length) * (i + 0.5), y, 0.86, it)).join('') +
  rect(x - 10, y, w + 20, 16, C.wood, 4) +
  rect(x - 10, y + 16, w + 20, 7, '#00000018', 3);
const njeri = {
  skin: SKIN[1],
  hair: 'braids',
  color: C.red,
  top: C.white,
  bottom: C.navy,
  apron: C.charcoal,
};
const hassan = {
  skin: SKIN[2],
  hair: 'kofia',
  color: C.white,
  top: '#3E8E7E',
  bottom: '#5B4A3A',
  beard: true,
};

const business = [
  // Bring your business online
  scene(
    YELLOW,
    circle(500, 420, 370, '#FFD95E') +
      cloud(150, 210, 1.1) +
      cloud(860, 160, 1) +
      shop() +
      g(
        430,
        800,
        1.45,
        duka({ w: 400, h: 400, wall: '#F6E9D2', dark: '#E0C99E', a: C.charcoal, b: C.white }),
      ) +
      g(170, 850, 1.1, crate(fruit([k.mango(), k.avocado(), k.mango(), k.avocado()], 34))) +
      g(330, 858, 1.1, crate(fruit([k.tomato(), k.tomato(), k.tomato()], 42))) +
      shadow(690, 940, 120) +
      g(
        690,
        938,
        1.3,
        person({
          ...njeri,
          left: [-84, -250, -60, -196],
          right: [90, -270, 84, -330],
          hold: g(
            96,
            -372,
            0.34,
            phone(
              rect(0, 0, 236, 150, YELLOW, 30) +
                g(62, 34, 0.3, mark('business', C.charcoal, YELLOW, { small: true })) +
                [0, 1, 2, 3]
                  .map((i) =>
                    rect(
                      18 + (i % 2) * 104,
                      168 + Math.floor(i / 2) * 118,
                      96,
                      106,
                      ['#FBE0DC', '#DDF3E6', '#DCEBFA', '#FFE7C2'][i],
                      14,
                    ),
                  )
                  .join(''),
            ),
            6,
          ),
          mouth: 'laugh',
        }),
      ) +
      line('M892 400C916 424 916 466 892 490M930 366C974 412 974 478 930 524', C.charcoal, 14),
  ),
  // Manage your products
  scene(
    YELLOW,
    rect(60, 130, 880, 640, '#FFF1C4', 40) +
      shelf(110, 330, 780, [
        k.unga(),
        k.milk(),
        k.soda(C.red),
        k.bread(),
        k.soda(C.green),
        k.unga(C.navy),
        k.pills(),
      ]) +
      shelf(110, 520, 780, [k.eggs(), k.gas(), k.unga(C.green), k.soda(), k.milk(), k.pineapple()]) +
      shop() +
      [
        [205, 368],
        [430, 368],
        [765, 368],
        [320, 558],
        [670, 558],
      ]
        .map(([x, y]) =>
          g(
            x,
            y,
            1,
            path('M-36 -18H30L44 0L30 18H-36Z', C.charcoal) +
              circle(28, 0, 5, YELLOW) +
              rect(-24, -5, 38, 10, YELLOW, 4),
          ),
        )
        .join('') +
      shadow(330, 946, 130) +
      g(330, 944, 1.35, person({ ...njeri, right: [100, -270, 122, -306], left: [-90, -254, -56, -196] })) +
      g(
        590,
        640,
        1.02,
        phone(
          rect(18, 36, 200, 190, '#FFF1C4', 20) +
            g(118, 200, 1.5, k.pineapple()) +
            line('M34 74V52H56M202 74V52H180M34 188V210H56M202 188V210H180', C.charcoal, 6) +
            rect(18, 246, 120, 14, C.charcoal, 7) +
            rect(18, 272, 80, 10, '#00000030', 5) +
            rect(18, 300, 96, 50, '#F1ECE0', 12) +
            rect(122, 300, 96, 50, '#F1ECE0', 12) +
            rect(30, 320, 46, 10, C.charcoal, 5) +
            rect(134, 320, 26, 10, C.charcoal, 5) +
            circle(196, 325, 11, C.green) +
            rect(18, 372, 200, 60, YELLOW, 18) +
            rect(78, 396, 80, 12, C.charcoal, 6),
        ),
        6,
      ) +
      g(840, 862, 1.25, crate(g(-34, -28, 0.95, k.pineapple()) + g(34, -28, 0.95, k.pineapple()))) +
      circle(452, 548, 19, SKIN[1]),
  ),
  // Receive orders
  scene(
    YELLOW,
    circle(500, 420, 380, '#FFD95E') +
      shelf(90, 330, 300, [k.unga(), k.milk(), k.soda(C.red)]) +
      shelf(640, 330, 280, [k.bread(), k.pills(), k.soda(C.green)]) +
      shadow(480, 780, 150) +
      g(
        500,
        830,
        1.38,
        person({
          ...hassan,
          legs: false,
          left: [-104, -246, -128, -176],
          right: [98, -238, 66, -178],
          apron: C.charcoal,
        }),
      ) +
      rect(0, 690, 1000, 40, '#8A5A33', 6) +
      rect(0, 730, 1000, 270, '#C98B4B') +
      line('M0 800H1000M0 880H1000M0 960H1000', '#B57A3E', 6) +
      g(255, 694, 1.35, k.parcel()) +
      g(640, 694, 1.35, bag('business', C.charcoal, YELLOW)) +
      g(780, 694, 1.05, k.parcel()) +
      g(500, 690, 1, g(-24, 0, 0.9, k.bread()) + g(50, 0, 0.9, k.milk())) +
      g(
        250,
        400,
        0.76,
        phone(
          rect(0, 0, 236, 476, C.white, 30) +
            [0, 1, 2]
              .map((i) =>
                g(
                  16,
                  36 + i * 142,
                  1,
                  rect(
                    0,
                    0,
                    204,
                    130,
                    i ? '#F4F2EA' : '#FFF1C4',
                    18,
                    i ? '' : `stroke="${YELLOW}" stroke-width="5"`,
                  ) +
                    rect(16, 18, 90, 13, C.charcoal, 6) +
                    rect(16, 42, 140, 9, '#00000030', 4) +
                    rect(16, 58, 110, 9, '#00000030', 4) +
                    (i
                      ? rect(16, 84, 76, 30, '#DDF3E6', 10)
                      : rect(16, 84, 82, 32, C.green, 10) +
                        rect(106, 84, 82, 32, '#fff', 10, 'stroke="#202124" stroke-width="3"')),
                ),
              )
              .join(''),
        ),
        -8,
      ) +
      g(
        370,
        210,
        1.2,
        circle(0, 0, 40, C.red) +
          path('M-17 12C-12 6 -14 -18 0 -18S12 6 17 12Z', C.white) +
          circle(0, 17, 5, C.white),
      ) +
      line('M112 190C92 212 84 236 86 262', C.charcoal, 12),
  ),
  // Manage deliveries
  scene(
    YELLOW,
    shop('#EDB50F') +
      line('M500 450L225 660M500 450V690M500 450L785 660', C.charcoal, 10, 'stroke-dasharray="2 24"') +
      g(500, 440, 1, duka({ w: 330, h: 330, wall: '#F6E9D2', dark: '#E0C99E', a: C.charcoal, b: C.white })) +
      circle(200, 740, 160, C.white) +
      circle(500, 790, 160, '#DDF3E6') +
      circle(800, 740, 160, '#DCEBFA') +
      g(212, 852, 0.95, k.bicycle({ color: C.red })) +
      g(
        172,
        852,
        0.62,
        person({
          skin: SKIN[0],
          hair: 'cap',
          color: C.charcoal,
          top: YELLOW,
          bottom: C.navy,
          right: [92, -262, 130, -236],
          left: [-80, -250, -70, -190],
        }),
      ) +
      g(500, 890, 0.66, boda({ rider: { top: C.charcoal, vest: C.green, helmet: C.green } })) +
      shadow(790, 866, 70) +
      g(
        770,
        864,
        0.62,
        person({
          ...amina,
          right: [92, -262, 116, -200],
          hold: g(128, -84, 1.1, bag('business', C.charcoal, YELLOW)),
        }),
      ) +
      [
        [310, 634, C.charcoal],
        [610, 684, C.green],
        [906, 634, C.navy],
      ]
        .map(([x, y, c]) => g(x, y, 0.62, tick(40, c)))
        .join(''),
  ),
  // Track your earnings
  scene(
    YELLOW,
    circle(520, 430, 370, '#FFD95E') +
      shop() +
      g(
        600,
        420,
        1,
        rect(-300, -290, 600, 510, C.white, 40) +
          rect(-256, -246, 170, 18, C.charcoal, 9) +
          rect(-256, -212, 110, 12, '#00000028', 6) +
          rect(116, -252, 140, 46, '#DDF3E6', 23) +
          line('M150 -220L172 -238L190 -226L220 -246', C.green, 9) +
          line('M-256 -100H256M-256 -10H256M-256 80H256', C.line, 5) +
          [110, 150, 130, 196, 230, 274]
            .map((h, i) =>
              rect(-240 + i * 84, 170 - h, 56, h, i === 5 ? C.green : i % 2 ? YELLOW : '#FFDD7A', 12),
            )
            .join('') +
          line('M-256 172H256', C.charcoal, 7),
      ) +
      shadow(290, 950, 140) +
      g(
        290,
        948,
        1.45,
        person({
          ...njeri,
          hair: 'bun',
          left: [-86, -250, -58, -196],
          right: [100, -286, 150, -346],
          mouth: 'laugh',
        }),
      ) +
      g(700, 900, 1.5, coins(3)) +
      g(806, 900, 1.5, coins(5)) +
      g(912, 900, 1.5, coins(7)) +
      g(
        560,
        906,
        1.2,
        g(
          0,
          0,
          1,
          rect(-56, -80, 112, 80, C.charcoal, 14) +
            rect(20, -52, 44, 26, YELLOW, 8) +
            circle(38, -39, 5, C.charcoal),
        ),
      ),
  ),
  // Your business
  scene(
    YELLOW,
    sun(170, 200, 60, '#FFF1C4') +
      cloud(800, 170, 1.2) +
      palm(80, 780, 1.4, '#3FA765', C.leafDark) +
      shop('#EDB50F') +
      g(
        510,
        800,
        1.62,
        duka({ w: 430, h: 400, wall: '#F6E9D2', dark: '#E0C99E', a: C.charcoal, b: C.white }),
      ) +
      g(
        510,
        826,
        0.95,
        person({
          ...njeri,
          legs: false,
          left: [-90, -262, -116, -330],
          right: [84, -240, 52, -186],
          mouth: 'laugh',
        }),
      ) +
      rect(168, 620, 684, 26, '#A9713F', 6) +
      rect(180, 645, 660, 155, '#E0C99E') +
      g(300, 622, 0.95, bag('business', C.charcoal, YELLOW)) +
      g(720, 622, 0.95, crate(fruit([k.tomato(), k.mango(), k.tomato()], 42), 140)) +
      [
        [150, 950, 0.92, { ...juma, right: [86, -262, 108, -340] }],
        [325, 975, 0.86, { ...amina, hair: 'hijab', color: C.navy }],
        [
          690,
          975,
          0.86,
          {
            skin: SKIN[0],
            hair: 'afro',
            top: C.red,
            bottom: 'url(#leso)',
            skirt: true,
            left: [-86, -262, -110, -344],
            mouth: 'laugh',
          },
        ],
        [826, 950, 0.94, { ...otieno, hold: g(80, -72, 0.9, bag('business', C.charcoal, YELLOW)) }],
      ]
        .map(([x, y, s, p]) => shadow(x, y + 2, 90 * s) + g(x, y, s, person(p)))
        .join(''),
  ),
];

// ---------------------------------------------------------------------------- riders: green hills, dusk roads, movement
const DUSK = '#0F5A30';
const road = (y = 760) =>
  rect(0, y, 1000, 1000 - y, '#22302A') +
  rect(0, y, 1000, 12, '#E9E4D0') +
  line(`M-20 ${y + 120}H1020`, C.yellow, 12, 'stroke-dasharray="80 60"');
const hills =
  path('M0 640C150 520 300 560 430 620C600 500 820 520 1000 620V800H0Z', '#137040') +
  path('M0 700C220 600 420 690 600 660C780 620 900 650 1000 690V800H0Z', '#17803F');
const kevo = { skin: SKIN[3], top: C.charcoal, vest: C.green, bottom: '#3B4A66', helmet: C.yellow };
const standing = { skin: SKIN[3], top: C.charcoal, vest: C.green, bottom: '#3B4A66' };

const rider = [
  // Earn around your neighbourhood
  scene(
    DUSK,
    circle(720, 330, 210, '#17803F') +
      circle(720, 330, 120, C.yellow) +
      cloud(250, 200, 1.1, '#FFFFFF', 0.18) +
      hills +
      k.flats(140, 770, 0.95, '#1E8C4C', '#FFE38A') +
      k.flats(270, 770, 0.72, '#177A40', '#FFE38A') +
      k.mosque(800, 770, 0.8, '#CFE9D8', '#A5D4B5') +
      palm(930, 780, 1.1, '#38B36A', '#23934F') +
      road(770) +
      g(530, 890, 1.42, boda({ color: C.yellow, box: C.white, boxMark: C.green, rider: kevo, light: false })),
  ),
  // Get delivery requests
  scene(
    DUSK,
    circle(560, 470, 370, '#137040') +
      circle(560, 470, 270, '#17803F') +
      hills.replace(/#1[0-9A-F]+/g, '#0C4C28') +
      rect(0, 780, 1000, 220, '#0C4C28') +
      g(
        610,
        500,
        1.42,
        phone(
          clip(
            'map2',
            '<rect width="236" height="476" rx="30"/>',
            k.streets(236, 476) + line('M60 150C90 100 130 130 176 84', C.green, 9),
          ) +
            g(60, 156, 0.42, pin(C.yellow, C.white, k.shopIcon(C.charcoal, 1))) +
            g(176, 90, 0.42, pin(C.green, C.white, k.houseIcon(C.green, 1))) +
            rect(12, 196, 212, 176, C.white, 22) +
            rect(28, 214, 84, 13, C.charcoal, 6) +
            rect(28, 236, 60, 9, '#00000030', 4) +
            g(172, 232, 0.62, coins(3)) +
            circle(38, 268, 8, C.yellow) +
            circle(38, 296, 8, C.green) +
            line('M38 278V286', '#B9BDC4', 4) +
            rect(56, 263, 100, 9, '#00000035', 4) +
            rect(56, 291, 76, 9, '#00000035', 4) +
            rect(28, 318, 180, 40, C.green, 14) +
            line('M106 338L114 346L130 330', C.white, 6) +
            rect(12, 384, 212, 76, '#FFFFFFD0', 22) +
            rect(28, 402, 70, 11, '#00000055', 5) +
            rect(28, 424, 110, 9, '#00000030', 4),
        ),
        5,
      ) +
      shadow(230, 930, 130) +
      g(
        235,
        928,
        1.42,
        person({
          ...standing,
          hair: 'helmet',
          color: C.yellow,
          left: [-84, -250, -62, -192],
          right: [96, -280, 128, -344],
          mouth: 'laugh',
          hold: rect(118, -384, 16, 34, SKIN[3], 8),
        }),
      ) +
      line('M850 170C886 200 900 236 898 276M892 122C948 168 970 230 964 296', C.yellow, 14),
  ),
  // Navigate with confidence
  scene(
    DUSK,
    circle(500, 260, 200, '#17803F') +
      circle(500, 260, 110, C.yellow) +
      path('M0 420H1000V1000H0Z', '#17803F') +
      path('M0 420H1000V440H0Z', '#1E9A50') +
      // The road ahead, with a turn.
      path('M150 1000L430 520C460 470 560 470 640 440L700 440C640 480 600 500 590 540L850 1000Z', '#22302A') +
      line('M500 960V860M505 800V730M512 680V630M520 590V560', C.yellow, 14) +
      k.mosque(180, 620, 0.98) +
      k.tree(850, 640, 1.15, '#38B36A') +
      g(
        850,
        830,
        1,
        rect(-90, -150, 180, 150, '#F6E9D2', 6) +
          rect(-110, -176, 220, 34, C.red, 8) +
          rect(-60, -110, 50, 110, '#5B6068', 6) +
          rect(-50, -98, 30, 26, '#DCEBFA', 4) +
          line('M-8 -80C20 -80 14 -20 30 -20', '#202124', 7) +
          rect(30, -110, 44, 110, '#8A5A33', 4),
      ) +
      g(
        120,
        860,
        1,
        k.crate(fruit([k.mango(), k.mango(), k.tomato()], 38)) +
          path('M-100 -170H100L74 -220H-74Z', C.orange) +
          line('M-84 -168V20M84 -168V20', C.woodDark, 9),
      ) +
      g(180, 372, 0.72, pin(C.yellow, C.white, tickless('M-14 0L-4 10L16 -12'))) +
      g(850, 392, 0.72, pin(C.yellow, C.white, tickless('M-14 0L-4 10L16 -12'))) +
      g(690, 440, 1.1, pin(C.orange, C.white, k.houseIcon(C.charcoal, 1.15))) +
      // Handlebars, with a phone between them.
      path('M260 1000C300 900 390 880 500 880S700 900 740 1000Z', C.yellow) +
      line('M90 950C200 860 330 880 400 900H600C670 880 800 860 910 950', '#17181A', 34) +
      line('M90 950L60 978M910 950L940 978', '#5B6068', 46) +
      rect(396, 640, 208, 270, '#17181A', 30) +
      g(
        406,
        650,
        1,
        clip(
          'map3',
          '<rect width="188" height="250" rx="22"/>',
          k.streets(188, 250) + line('M60 250C70 180 120 170 122 110S150 60 150 30', C.green, 14),
        ) + g(94, 172, 1, circle(0, 0, 30, C.green) + path('M0 -18L15 14L0 6L-15 14Z', C.white)),
      ),
  ),
  // Complete deliveries
  scene(
    DUSK,
    circle(500, 440, 380, '#137040') +
      g(720, 850, 1.55, k.coastHouse({ w: 330, h: 450, door: false, wall: '#F6E9D2' }) + k.carvedDoor(1.1)) +
      rect(0, 846, 1000, 154, '#0C4C28') +
      rect(560, 838, 320, 24, '#CDB48A', 6) +
      shadow(690, 884, 110) +
      g(
        705,
        882,
        1.12,
        person({
          ...amina,
          color: C.orange,
          left: [-86, -268, -126, -250],
          right: [80, -240, 34, -224],
          mouth: 'laugh',
        }),
      ) +
      shadow(355, 932, 120) +
      g(
        350,
        930,
        1.2,
        person({
          ...standing,
          hair: 'helmet',
          color: C.yellow,
          left: [-84, -250, -60, -196],
          right: [94, -270, 146, -254],
          hold: g(180, -164, 1.12, bag('kiosk', C.yellow, C.charcoal)),
        }),
      ) +
      // The PIN and the photo, which prove it.
      g(
        270,
        226,
        1,
        rect(-170, -70, 340, 140, C.white, 34) +
          path('M40 60L70 112L96 60Z', C.white) +
          [-114, -38, 38, 114]
            .map(
              (x, i) =>
                rect(x - 30, -38, 60, 76, i < 3 ? '#DDF3E6' : '#FFF1C4', 14) +
                circle(x, 0, 11, i < 3 ? C.green : C.charcoal),
            )
            .join(''),
      ) +
      g(505, 236, 0.86, tick(56, C.yellow).replace(C.white, C.charcoal)) +
      g(
        120,
        420,
        1,
        circle(0, 0, 62, C.yellow) +
          rect(-34, -20, 68, 46, C.charcoal, 10) +
          rect(-14, -30, 28, 14, C.charcoal, 5) +
          circle(0, 3, 14, C.yellow),
      ),
  ),
  // Track your earnings
  scene(
    DUSK,
    circle(480, 480, 380, '#137040') +
      circle(480, 480, 280, '#17803F') +
      rect(0, 850, 1000, 150, '#0C4C28') +
      g(
        450,
        490,
        1.45,
        phone(
          rect(0, 0, 236, 190, C.green, 30) +
            rect(0, 150, 236, 40, C.green) +
            rect(24, 48, 80, 10, '#ffffff99', 5) +
            rect(24, 72, 140, 26, C.white, 10) +
            rect(24, 116, 88, 28, C.yellow, 14) +
            rect(12, 166, 212, 150, C.white, 22) +
            [44, 70, 56, 92, 78, 104, 30]
              .map((h, i) => rect(26 + i * 28, 300 - h, 18, h, i === 5 ? C.yellow : C.green, 6))
              .join('') +
            [0, 1, 2]
              .map((i) =>
                g(
                  12,
                  328 + i * 46,
                  1,
                  rect(0, 0, 212, 38, C.white, 12) +
                    circle(22, 19, 10, '#DDF3E6') +
                    line('M17 19L21 23L28 15', C.green, 3.5) +
                    rect(42, 14, 70, 9, '#00000040', 4) +
                    rect(160, 13, 38, 11, C.green, 5),
                ),
              )
              .join(''),
          '#EEF3EA',
        ),
        -5,
      ) +
      g(760, 900, 1.7, coins(4)) +
      g(880, 900, 1.7, coins(7)) +
      // A helmet.
      g(
        170,
        900,
        1.5,
        path('M-84 0C-104 -120 -10 -150 40 -120C84 -96 92 -50 84 -30L10 -34C-4 -30 -10 0 -14 0Z', C.yellow) +
          path('M10 -36L88 -32L82 -66C60 -76 26 -76 8 -64Z', C.charcoal) +
          line('M-66 -30C-70 -80 -30 -108 10 -106', '#ffffff66', 10) +
          line('M-30 0H-70', '#C98A00', 12),
      ) +
      g(
        820,
        300,
        1,
        circle(0, 0, 86, C.yellow) +
          line('M-42 26L-12 -6L10 14L44 -28', C.charcoal, 14) +
          line('M18 -32H46V-4', C.charcoal, 14),
      ),
  ),
  // Deliver locally. Earn confidently.
  scene(
    DUSK,
    circle(500, 400, 330, '#17803F') +
      circle(500, 400, 230, C.yellow) +
      hills +
      k.mosque(190, 770, 0.8, '#CFE9D8', '#A5D4B5') +
      k.flats(850, 770, 0.9, '#1E8C4C', '#FFE38A') +
      palm(960, 790, 1.2, '#38B36A', '#23934F') +
      road(780) +
      g(560, 900, 1.36, boda({ color: C.green, box: null })) +
      shadow(330, 960, 130) +
      g(
        330,
        958,
        1.62,
        person({
          ...standing,
          hair: 'fade',
          left: [-92, -254, -70, -196],
          right: [88, -258, 110, -200],
          mouth: 'laugh',
          hold: g(
            -78,
            -176,
            0.9,
            path('M-46 20C-60 -40 -20 -62 14 -54C46 -46 54 -10 46 20Z', C.yellow) +
              path('M8 -10L50 -8L48 -28Q28 -38 8 -28Z', C.charcoal),
          ),
        }),
      ),
  ),
];
function tickless(d) {
  return line(d, C.green, 9);
}

export const scenes = { customer, business, rider };

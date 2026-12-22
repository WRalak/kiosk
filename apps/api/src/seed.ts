import { ADMIN_ROLES, ADMIN_ROLE_LABELS, defaultCommissionPct, ESTATE_CENTRES, ESTATES } from '@kiosk/shared';
import type { Category, Estate, StaffRole } from '@kiosk/shared';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { AdminUser } from './models/admin';
import { Address, Promotion, Settings, Zone } from './models/commerce';
import { Account, RoleGrant } from './models/identity';
import { Business, Product, Rider, Staff } from './models/marketplace';
import { hashPassword } from './services/admin-auth';
import { newTotpSecret, type Vault } from './services/crypto';

type Seed = [
  name: string,
  section: string,
  price: number,
  stock: number,
  extra?: Partial<{
    wasPrice: number;
    description: string;
    lowStockAt: number;
    variants: { label: string; price: number }[];
    addons: { label: string; price: number }[];
    flags: { prescription?: boolean; ageRestricted?: boolean };
  }>,
];
const size = (label: string, price: number) => ({ label, price });

/** Products the designs have an illustration for. */
const ART: Record<string, string> = {
  'Jogoo Maize Flour 2kg': 'flour',
  'Brookside Milk': 'milk',
  Eggs: 'eggs',
  'White Bread': 'bread',
  'Chicken Pilau': 'pilau',
  'Beef Biryani': 'biryani',
  'Chapati (2 pcs)': 'chapati',
  'Beef Samosa ×3': 'samosa',
  'Fresh passion juice': 'juice',
  'Gas refill': 'gas',
};

interface Shop {
  name: string;
  category: Category;
  cover?: string;
  estate: Estate;
  landmark: string;
  hours: [string, string];
  minOrder: number;
  rating: [number, number];
  till: string;
  owner: [phone: string, name: string];
  staff?: [phone: string, name: string, role: StaffRole][];
  products: Seed[];
}

const SHOPS: Shop[] = [
  {
    name: 'Mama Wanjiku Kiosk',
    cover: 'art:cover-mama-wanjiku',
    category: 'groceries',
    estate: 'Bamburi',
    landmark: 'Opposite Bamburi Total, next to the chemist',
    hours: ['07:00', '21:00'],
    minOrder: 100,
    rating: [4.8, 204],
    till: '5123456',
    owner: ['254722000001', 'Wanjiku Kamau'],
    staff: [
      ['254701772014', 'Juma Bakari', 'order_manager'],
      ['254733410220', 'Grace Achieng', 'cashier'],
    ],
    products: [
      ['Jogoo Maize Flour 2kg', 'Flour and rice', 165, 36, { lowStockAt: 6 }],
      [
        'Brookside Milk',
        'Dairy',
        65,
        24,
        { lowStockAt: 6, variants: [size('500 ml', 65), size('1 litre', 120)] },
      ],
      ['Eggs', 'Dairy', 18, 3, { lowStockAt: 5, variants: [size('Each', 18), size('Tray of 30', 520)] }],
      ['White Bread', 'Bakery', 70, 0, { lowStockAt: 4, variants: [size('400g', 70), size('600g', 105)] }],
      ['Cooking oil 1L', 'Cooking', 320, 2, { lowStockAt: 5 }],
      ['Royco Mchuzi Mix', 'Cooking', 60, 4, { lowStockAt: 5 }],
    ],
  },
  {
    name: 'Swahili Bites Restaurant',
    cover: 'art:cover-swahili-bites',
    category: 'restaurants',
    estate: 'Nyali',
    landmark: 'Opposite City Mall',
    hours: ['06:00', '23:30'],
    minOrder: 300,
    rating: [4.9, 312],
    till: '7710023',
    owner: ['254722000002', 'Hassan Said'],
    products: [
      [
        'Chicken Pilau',
        'Pilau & Biryani',
        450,
        40,
        {
          description: 'Fragrant spiced rice with tender chicken, served with kachumbari.',
          variants: [size('Regular', 450), size('Large', 600)],
          addons: [size('Extra kachumbari', 30), size('Pili pili sauce', 20)],
        },
      ],
      [
        'Beef Biryani',
        'Pilau & Biryani',
        520,
        30,
        { wasPrice: 600, description: 'Layered rice and slow-cooked beef.' },
      ],
      ['Chapati (2 pcs)', 'Snacks', 60, 80],
      ['Beef Samosa ×3', 'Snacks', 150, 60, { description: 'Three crisp samosas with lime.' }],
      ['Fresh passion juice', 'Drinks', 120, 40],
    ],
  },
  {
    name: 'Family Pharmacy',
    cover: 'art:cover-family-pharmacy',
    category: 'pharmacy',
    estate: 'Bamburi',
    landmark: 'Next to Bamburi Mtambo stage',
    hours: ['08:00', '22:00'],
    minOrder: 100,
    rating: [4.7, 98],
    till: '6612209',
    owner: ['254722000003', 'Dr. Achieng'],
    products: [
      ['Panadol Advance ×10', 'Pain relief', 120, 80],
      ['Plasters ×20', 'First aid', 150, 40],
      ['Amoxicillin 500mg', 'Prescription', 350, 20, { flags: { prescription: true } }],
    ],
  },
  {
    name: 'Pwani Gas Depot',
    cover: 'art:cover-pwani-gas',
    category: 'gas',
    estate: 'Likoni',
    landmark: 'Near the ferry, Likoni side',
    hours: ['07:00', '20:00'],
    minOrder: 0,
    rating: [4.6, 77],
    till: '8840117',
    owner: ['254722000004', 'Salim Bakari'],
    products: [
      ['Gas refill', 'Refills', 1350, 25, { variants: [size('6 kg', 1350), size('13 kg', 2800)] }],
      ['Gas regulator', 'Accessories', 950, 12],
    ],
  },
  {
    name: 'Tudor Bakery & Café',
    cover: 'art:cover-tudor-bakery',
    category: 'bakery',
    estate: 'Tudor',
    landmark: 'Tudor Four, by the roundabout',
    hours: ['06:00', '21:00'],
    minOrder: 150,
    rating: [4.6, 120],
    till: '7123321',
    owner: ['254722000005', 'Zainab Omar'],
    products: [
      ['Mahamri ×5', 'Fresh today', 100, 50],
      ['Vanilla cake', 'Cakes', 1200, 6, { variants: [size('1 kg', 1200), size('2 kg', 2200)] }],
      ['Cappuccino', 'Drinks', 220, 40],
    ],
  },
  {
    name: 'Coast Butchery',
    cover: 'art:cover-coast-butchery',
    category: 'butchery',
    estate: 'Kisauni',
    landmark: 'Kisauni Road, next to Kengeleni market',
    hours: ['07:00', '20:00'],
    minOrder: 300,
    rating: [4.7, 64],
    till: '6623019',
    owner: ['254722000006', 'Said Mohamed'],
    products: [
      ['Beef, bone in', 'Beef', 620, 40, { variants: [size('1 kg', 620), size('½ kg', 320)] }],
      ['Goat meat 1 kg', 'Goat', 850, 20],
    ],
  },
  {
    name: 'Mtwapa Corner Shop',
    category: 'groceries',
    estate: 'Mtwapa',
    landmark: 'Mtwapa stage, by the footbridge',
    hours: ['07:00', '22:00'],
    minOrder: 100,
    rating: [4.4, 41],
    till: '7345120',
    owner: ['254722000007', 'Riziki Charo'],
    products: [
      ['Sugar 1kg', 'Cooking', 180, 40],
      ['Tusker Lager 500ml', 'Drinks', 250, 48, { flags: { ageRestricted: true } }],
    ],
  },
  {
    name: 'Three Roles Test Shop',
    category: 'household',
    estate: 'Mombasa CBD',
    landmark: 'Moi Avenue, near the tusks',
    hours: ['00:00', '23:59'],
    minOrder: 0,
    rating: [4.5, 10],
    till: '5550003',
    owner: ['254711000003', 'Test Person'],
    products: [['Bar soap', 'Cleaning', 150, 100]],
  },
];

const RIDERS = [
  ['254798551220', 'Kevin Otieno', 'motorbike', 'KMFA 123B', 'Nyali', 4.9, 96],
  ['254701772013', 'Juma Bakari', 'motorbike', 'KMDD 442K', 'Likoni', 4.8, 93],
  ['254733019882', 'Ali Hamisi', 'tuktuk', 'KTWA 551L', 'Changamwe', 4.7, 91],
  ['254745220117', 'Mercy Wanjiru', 'bicycle', undefined, 'Tudor', 4.9, 97],
  ['254711000003', 'Test Person', 'motorbike', 'KMTE 003T', 'Mombasa CBD', 4.5, 90],
] as const;

const FEES: Record<Estate, number> = {
  Bamburi: 60,
  Nyali: 70,
  Kisauni: 60,
  Mtwapa: 80,
  Likoni: 80,
  Tudor: 60,
  Changamwe: 70,
  'Mombasa CBD': 60,
};

export interface AdminLogin {
  role: string;
  email: string;
  password: string;
  secret: string;
}

async function person(phone: string, name: string) {
  const found = await Account.findOne({ phone });
  if (found) return found;
  const account = await Account.create({ phone, name });
  await RoleGrant.create({ accountId: account._id, role: 'customer', status: 'approved' });
  return account;
}

/** Fills an empty database. The caller checks the environment. */
export async function seed(vault: Vault): Promise<AdminLogin[]> {
  await Settings.create({ _id: 'platform' });
  await Zone.create(
    ESTATES.map((estate) => {
      // Rough squares around each estate, until staff draw the real zones.
      const [lng, lat] = ESTATE_CENTRES[estate];
      const d = 0.012;
      const ring = [
        [lng - d, lat - d],
        [lng + d, lat - d],
        [lng + d, lat + d],
        [lng - d, lat + d],
        [lng - d, lat - d],
      ];
      return {
        estate,
        deliveryFee: FEES[estate],
        polygon: { type: 'Polygon' as const, coordinates: [ring] },
      };
    }),
  );

  const amina = await person('254712345678', 'Amina Hassan');
  await Address.create({
    accountId: amina._id,
    label: 'Home',
    estate: 'Bamburi',
    landmark: 'Near Mama Njeri’s gate, blue gate',
    building: 'House 14',
    location: { type: 'Point', coordinates: [39.7195, -3.9945] },
  });

  const startsAt = new Date();
  const days = (n: number) => new Date(startsAt.getTime() + n * 86_400_000);
  for (const [index, shop] of SHOPS.entries()) {
    const [lng, lat] = ESTATE_CENTRES[shop.estate];
    const business = await Business.create({
      name: shop.name,
      category: shop.category,
      cover: shop.cover,
      estate: shop.estate,
      landmark: shop.landmark,
      location: { type: 'Point', coordinates: [lng + (index % 3) * 0.002, lat + (index % 2) * 0.002] },
      opensAt: shop.hours[0],
      closesAt: shop.hours[1],
      open: true,
      minOrder: shop.minOrder,
      deliveryModes: ['kiosk_rider', 'own_staff', 'pickup'],
      till: shop.till,
      kraPin: `A00${1000000 + index}K`,
      commissionPct: defaultCommissionPct(shop.category),
      status: 'active',
      rating: shop.rating[0],
      ratingCount: shop.rating[1],
    });
    const products = await Product.create(
      shop.products.map(([name, section, price, stock, extra]) => ({
        businessId: business._id,
        name,
        section,
        price,
        stock,
        ...(ART[name] && { images: [`art:${ART[name]}`] }),
        ...extra,
      })),
    );
    for (const [phone, name, staffRole] of [
      [...shop.owner, 'owner' as const],
      ...(shop.staff ?? []),
    ] as const) {
      const account = await person(phone, name);
      await Staff.create({ businessId: business._id, accountId: account._id, staffRole });
      await RoleGrant.create({
        accountId: account._id,
        role: 'business',
        status: 'approved',
        businessId: business._id,
        staffRole,
      });
      await Account.updateOne({ _id: account._id }, { $set: { activeRole: 'business' } });
    }
    if (shop.name === 'Mama Wanjiku Kiosk')
      await Promotion.create({
        businessId: business._id,
        name: '10% off cooking oil',
        type: 'percent',
        value: 10,
        productIds: products.filter((p) => p.name.startsWith('Cooking oil')).map((p) => p._id),
        startsAt,
        endsAt: days(7),
      });
  }

  for (const [phone, name, vehicle, plate, estate, rating, onTimePct] of RIDERS) {
    const account = await person(phone, name);
    const rider = await Rider.create({ accountId: account._id, vehicle, plate, estate, rating, onTimePct });
    await RoleGrant.create({ accountId: account._id, role: 'rider', status: 'approved', riderId: rider._id });
    await Account.updateOne({ _id: account._id }, { $set: { activeRole: 'rider' } });
  }
  await Account.updateOne({ phone: '254711000003' }, { $set: { activeRole: 'customer' } });

  await Promotion.create([
    {
      name: 'KSh 50 off your first order',
      code: 'KARIBU',
      type: 'fixed',
      value: 50,
      firstOrderOnly: true,
      budget: 300_000,
      startsAt,
      endsAt: days(60),
    },
    {
      name: 'Free delivery over KSh 1,500',
      code: 'FREEDEL',
      type: 'free_delivery',
      minSpend: 1500,
      estates: ['Nyali', 'Bamburi'],
      budget: 150_000,
      startsAt,
      endsAt: days(60),
    },
  ]);

  return Promise.all(
    ADMIN_ROLES.map(async (role) => {
      const password = randomBytes(12).toString('base64url');
      const secret = newTotpSecret();
      const email = `${role.replace('_', '.')}@kiosk.co.ke`;
      await AdminUser.create({
        email,
        name: ADMIN_ROLE_LABELS[role],
        role,
        passwordHash: await hashPassword(password),
        totpSecret: vault.encrypt(secret),
      });
      return { role: ADMIN_ROLE_LABELS[role], email, password, secret };
    }),
  );
}

export const isEmpty = async () => !(await Account.exists({})) && !(await AdminUser.exists({}));

export async function clearDatabase(): Promise<void> {
  // The driver's own call: the audit log refuses deletes through its model.
  await Promise.all(Object.values(mongoose.models).map((m) => m.collection.deleteMany({})));
}

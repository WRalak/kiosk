import {
  ADMIN_ROLE_LABELS,
  ADMIN_ROLE_NOTES,
  ADMIN_ROLES,
  ESTATE_CENTRES,
  FIRST_CATEGORIES,
  MOMBASA_ESTATES,
} from '@kiosk/shared-types';
import { CategoryRow } from './models/marketplace';
import type { Env } from './env';
import { AdminRoleRow } from './models/admin';
import { Address, Zone } from './models/commerce';
import { Account, RoleGrant } from './models/identity';
import { Business, Product, Rider, Staff } from './models/marketplace';
import { squareAround } from './services/zones';

const FEES: Record<(typeof MOMBASA_ESTATES)[number], number> = {
  Bamburi: 60,
  Nyali: 70,
  Kisauni: 60,
  Mtwapa: 80,
  Likoni: 80,
  Tudor: 60,
  Changamwe: 70,
  'Mombasa CBD': 60,
};

/** The launch city. Adds any of its delivery zones that isn't there yet. Zones staff have changed are left alone. */
export async function setupZones(): Promise<number> {
  const existing = new Set((await Zone.find()).map((z) => z.estate));
  const missing = MOMBASA_ESTATES.filter((estate) => !existing.has(estate));
  await Zone.create(
    // Rough squares around each estate, until staff draw the real zones.
    missing.map((estate) => ({
      estate,
      deliveryFee: FEES[estate],
      centre: ESTATE_CENTRES[estate],
      polygon: squareAround(ESTATE_CENTRES[estate], 1.33),
    })),
  );
  return missing.length;
}

/** KIOSK's own staff roles. Adds any that isn't there yet, as the migration does for a database that has some. */
export async function setupRoles(): Promise<void> {
  const known = (await AdminRoleRow.find()).map((r) => r.key);
  await AdminRoleRow.create(
    ADMIN_ROLES.filter((key) => !known.includes(key)).map((key) => ({
      key,
      name: ADMIN_ROLE_LABELS[key],
      note: ADMIN_ROLE_NOTES[key],
      builtIn: true,
      by: 'KIOSK',
    })),
  );
}

/** The kinds of shop KIOSK starts with. Adds any that isn't there yet, and leaves what staff changed alone. */
export async function setupCategories(): Promise<void> {
  const known = new Set((await CategoryRow.find()).map((c) => c.key));
  // Those with something under them come first in the list, so a parent is there before what is under it.
  await CategoryRow.create(
    FIRST_CATEGORIES.map((c, sort) => ({ c, sort }))
      .filter(({ c }) => !known.has(c.key))
      .map(({ c: { parent, ...c }, sort }) => ({ ...c, parentKey: parent, sort })),
  );
}

const REVIEW_SHOP = 'KIOSK Review Shop';
const REVIEW_PRODUCTS = [
  ['Jogoo Maize Flour 2kg', 'Food', 210, 'flour'],
  ['Brookside Milk', 'Drinks', 65, 'milk'],
  ['White Bread', 'Bakery', 65, 'bread'],
  ['Eggs', 'Food', 450, 'eggs'],
] as const;

/**
 * Gives every login in REVIEW_LOGINS all three roles and one shared shop, so a store reviewer can try the
 * whole app alone. Customers never see the shop, and nothing in it is real money.
 */
export async function setupReviewers(logins: Env['REVIEW_LOGINS']): Promise<number> {
  if (!logins.length) return 0;
  const location = { type: 'Point' as const, coordinates: ESTATE_CENTRES.Nyali };
  let shop = await Business.findOne({ review: true, name: REVIEW_SHOP });
  if (!shop) {
    shop = await Business.create({
      name: REVIEW_SHOP,
      category: 'groceries',
      cover: 'art:cover-mama-wanjiku',
      estate: 'Nyali',
      landmark: 'Test shop for app review',
      location,
      opensAt: '00:00',
      closesAt: '23:59',
      open: true,
      minOrder: 0,
      deliveryModes: ['kiosk_rider', 'own_staff', 'pickup'],
      phone: logins[0]!.phone,
      till: '0000000',
      kraPin: 'A000000000Z',
      status: 'active',
      review: true,
    });
    await Product.create(
      REVIEW_PRODUCTS.map(([name, section, price, art]) => ({
        businessId: shop!.id,
        name,
        section,
        price,
        stock: 10_000,
        images: [`art:${art}`],
      })),
    );
  }
  for (const { phone } of logins) {
    const known = await Account.findOne({ phone });
    // A real customer's number must not be turned into a test account by a typing mistake.
    if (known && known.name !== 'App Review')
      throw new Error('A number in REVIEW_LOGINS already belongs to a real account. Use an unused number.');
    const account = known ?? (await Account.create({ phone, name: 'App Review' }));
    const grant = (role: 'customer' | 'business' | 'rider', ids: object = {}) =>
      RoleGrant.updateOne(
        { accountId: account.id, role },
        { $setOnInsert: { status: 'approved', ...ids } },
        { upsert: true },
      );
    await grant('customer');
    if (!(await Address.exists({ accountId: account.id })))
      await Address.create({
        accountId: account.id,
        label: 'Home',
        estate: 'Bamburi',
        landmark: 'Test address for app review',
        building: 'House 1',
        location: { type: 'Point', coordinates: ESTATE_CENTRES.Bamburi },
      });
    if (!(await Staff.exists({ accountId: account.id, businessId: shop.id })))
      await Staff.create({ businessId: shop.id, accountId: account.id, staffRole: 'owner' });
    await grant('business', { businessId: shop.id, staffRole: 'owner' });
    const rider =
      (await Rider.findOne({ accountId: account.id })) ??
      (await Rider.create({
        accountId: account.id,
        vehicle: 'motorbike',
        plate: 'KMTE 000R',
        estate: 'Nyali',
      }));
    await grant('rider', { riderId: rider.id });
  }
  return logins.length;
}

import { ESTATE_CENTRES, ESTATES, type Estate } from '@kiosk/shared-types';
import type { Env } from './env';
import { Address, Zone } from './models/commerce';
import { Account, RoleGrant } from './models/identity';
import { Business, Product, Rider, Staff } from './models/marketplace';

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

/** Adds any delivery zone that isn't there yet. Zones staff have changed are left alone. */
export async function setupZones(): Promise<number> {
  const existing = new Set((await Zone.find()).map((z) => z.estate));
  const missing = ESTATES.filter((estate) => !existing.has(estate));
  await Zone.create(
    missing.map((estate) => {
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
  return missing.length;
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
        businessId: shop!._id,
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
        { accountId: account._id, role },
        { $setOnInsert: { status: 'approved', ...ids } },
        { upsert: true },
      );
    await grant('customer');
    if (!(await Address.exists({ accountId: account._id })))
      await Address.create({
        accountId: account._id,
        label: 'Home',
        estate: 'Bamburi',
        landmark: 'Test address for app review',
        building: 'House 1',
        location: { type: 'Point', coordinates: ESTATE_CENTRES.Bamburi },
      });
    if (!(await Staff.exists({ accountId: account._id, businessId: shop._id })))
      await Staff.create({ businessId: shop._id, accountId: account._id, staffRole: 'owner' });
    await grant('business', { businessId: shop._id, staffRole: 'owner' });
    const rider =
      (await Rider.findOne({ accountId: account._id })) ??
      (await Rider.create({
        accountId: account._id,
        vehicle: 'motorbike',
        plate: 'KMTE 000R',
        estate: 'Nyali',
      }));
    await grant('rider', { riderId: rider._id });
  }
  return logins.length;
}

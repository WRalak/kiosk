import type { Category, PhotoSize } from '@kiosk/shared-types';
import type { ImageSource } from 'expo-image';
import { API_URL } from './config';

type Art = ImageSource | number;

/** Illustrations from the designs. The API names one as `art:pilau`; anything else is a photo's address. */
const ART: Record<string, Art> = {
  biryani: require('../../assets/art/biryani.png'),
  bread: require('../../assets/art/bread.png'),
  chapati: require('../../assets/art/chapati.png'),
  eggs: require('../../assets/art/eggs.png'),
  flour: require('../../assets/art/flour.png'),
  gas: require('../../assets/art/gas.png'),
  greens: require('../../assets/art/greens.png'),
  juice: require('../../assets/art/juice.png'),
  milk: require('../../assets/art/milk.png'),
  pilau: require('../../assets/art/pilau.png'),
  samosa: require('../../assets/art/samosa.png'),
  'cover-coast-butchery': require('../../assets/art/cover-coast-butchery.png'),
  'cover-family-pharmacy': require('../../assets/art/cover-family-pharmacy.png'),
  'cover-mama-wanjiku': require('../../assets/art/cover-mama-wanjiku.png'),
  'cover-pwani-gas': require('../../assets/art/cover-pwani-gas.png'),
  'cover-swahili-bites': require('../../assets/art/cover-swahili-bites.png'),
  'cover-tudor-bakery': require('../../assets/art/cover-tudor-bakery.png'),
};
export const logo: Art = require('../../assets/art/logo.png');
export const roleArt = {
  customer: require('../../assets/art/role-customer.png') as Art,
  business: require('../../assets/art/role-business.png') as Art,
};
export const avatars = {
  customer: require('../../assets/art/avatar-customer.png') as Art,
  rider: require('../../assets/art/avatar-rider.png') as Art,
};

/** The eight shown on the home screen, in the designs' order. */
export const CATEGORY_ART: Partial<Record<Category, Art>> = {
  groceries: ART.flour,
  restaurants: ART.pilau,
  pharmacy: ART.milk,
  gas: ART.gas,
  bakery: ART.bread,
  butchery: ART.eggs,
  mama_mboga: ART.greens,
  drinks: ART.juice,
};

/** Lists ask for the small size, 480 pixels; only a photo across the whole screen needs the large one. */
export function picture(name: string | null | undefined, size: PhotoSize = 'small'): Art | null {
  if (!name) return null;
  if (name.startsWith('art:')) return ART[name.slice(4)] ?? null;
  if (name.startsWith('/v1/photos/')) return { uri: `${API_URL}${name}?size=${size}` };
  return name.startsWith('https://') ? { uri: name } : null;
}

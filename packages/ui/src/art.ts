import type { Category, PhotoSize } from '@kiosk/shared-types';
import type { ImageSource } from 'expo-image';
import { API_URL } from '@kiosk/api-client/config';
import { saving } from '@kiosk/api-client/settings';

type Art = ImageSource | number;

/** Illustrations from the designs. The API names one as `art:pilau`; anything else is a photo's address. */
const ART: Record<string, Art> = {
  biryani: require('../assets/biryani.png'),
  bread: require('../assets/bread.png'),
  chapati: require('../assets/chapati.png'),
  eggs: require('../assets/eggs.png'),
  flour: require('../assets/flour.png'),
  gas: require('../assets/gas.png'),
  greens: require('../assets/greens.png'),
  juice: require('../assets/juice.png'),
  milk: require('../assets/milk.png'),
  pilau: require('../assets/pilau.png'),
  samosa: require('../assets/samosa.png'),
  'cover-coast-butchery': require('../assets/cover-coast-butchery.png'),
  'cover-family-pharmacy': require('../assets/cover-family-pharmacy.png'),
  'cover-mama-wanjiku': require('../assets/cover-mama-wanjiku.png'),
  'cover-pwani-gas': require('../assets/cover-pwani-gas.png'),
  'cover-swahili-bites': require('../assets/cover-swahili-bites.png'),
  'cover-tudor-bakery': require('../assets/cover-tudor-bakery.png'),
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
  kiosks: ART['cover-mama-wanjiku'],
  supermarkets: ART.flour,
  convenience: ART.milk,
  farm: ART.greens,
};

/** Lists ask for the small size, 480 pixels; only a photo across the whole screen needs the large one. Data saver takes 240. */
export function picture(name: string | null | undefined, size: PhotoSize = 'small'): Art | null {
  if (!name) return null;
  if (name.startsWith('art:')) return ART[name.slice(4)] ?? null;
  if (name.startsWith('/v1/photos/')) return { uri: `${API_URL}${name}?size=${saving() ? 'tiny' : size}` };
  return name.startsWith('https://') ? { uri: name } : null;
}

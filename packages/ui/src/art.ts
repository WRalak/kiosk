import type { Category, PhotoSize } from '@kiosk/shared-types';
import type { ImageSource } from 'expo-image';
import { API_URL } from '@kiosk/api-client/config';
import { saving } from '@kiosk/api-client/settings';
import { goodOf, type Good } from './goods';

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
/** Real photos, shown until a shop adds its own. Whose they are: `@kiosk/design-tokens/photos`. */
const GOODS: Record<Good, Art> = {
  avocado: require('../assets/goods/avocado.webp'),
  bananas: require('../assets/goods/bananas.webp'),
  beans: require('../assets/goods/beans.webp'),
  beef: require('../assets/goods/beef.webp'),
  beer: require('../assets/goods/beer.webp'),
  biryani: require('../assets/goods/biryani.webp'),
  bread: require('../assets/goods/bread.webp'),
  cabbage: require('../assets/goods/cabbage.webp'),
  cake: require('../assets/goods/cake.webp'),
  carrots: require('../assets/goods/carrots.webp'),
  chapati: require('../assets/goods/chapati.webp'),
  chicken: require('../assets/goods/chicken.webp'),
  coffee: require('../assets/goods/coffee.webp'),
  eggs: require('../assets/goods/eggs.webp'),
  fish: require('../assets/goods/fish.webp'),
  flour: require('../assets/goods/flour.webp'),
  greens: require('../assets/goods/greens.webp'),
  juice: require('../assets/goods/juice.webp'),
  mandazi: require('../assets/goods/mandazi.webp'),
  mangoes: require('../assets/goods/mangoes.webp'),
  milk: require('../assets/goods/milk.webp'),
  oil: require('../assets/goods/oil.webp'),
  onions: require('../assets/goods/onions.webp'),
  passion: require('../assets/goods/passion.webp'),
  pharmacy: require('../assets/goods/pharmacy.webp'),
  pilau: require('../assets/goods/pilau.webp'),
  plasters: require('../assets/goods/plasters.webp'),
  potatoes: require('../assets/goods/potatoes.webp'),
  rice: require('../assets/goods/rice.webp'),
  samosa: require('../assets/goods/samosa.webp'),
  soap: require('../assets/goods/soap.webp'),
  spice: require('../assets/goods/spice.webp'),
  stove: require('../assets/goods/stove.webp'),
  sugar: require('../assets/goods/sugar.webp'),
  tea: require('../assets/goods/tea.webp'),
  tissue: require('../assets/goods/tissue.webp'),
  tomatoes: require('../assets/goods/tomatoes.webp'),
  toothpaste: require('../assets/goods/toothpaste.webp'),
  water: require('../assets/goods/water.webp'),
  wine: require('../assets/goods/wine.webp'),
};
/** What stands for a kind of shop. The rest show an icon. */
export const CATEGORY_PHOTO: Partial<Record<Category, Art>> = {
  groceries: GOODS.eggs,
  kiosks: GOODS.bread,
  supermarkets: GOODS.carrots,
  convenience: GOODS.milk,
  restaurants: GOODS.biryani,
  pharmacy: GOODS.pharmacy,
  gas: GOODS.stove,
  bakery: GOODS.cake,
  butchery: GOODS.beef,
  mama_mboga: GOODS.tomatoes,
  fish: GOODS.fish,
  drinks: GOODS.juice,
  farm: GOODS.cabbage,
  wines_spirits: GOODS.wine,
  wine_shops: GOODS.wine,
  beer_distributors: GOODS.beer,
};

/** A photo somebody took of this very thing, and not one of our drawings. */
export const ownPhoto = (images: readonly (string | null)[]) =>
  images.some((i) => i && !i.startsWith('art:'));

/** The example photo for a product whose shop has added none, when its name says what it is. */
export function example(name: string | undefined): Art | null {
  const good = name ? goodOf(name) : null;
  return good && GOODS[good];
}

/** Lists ask for the small size, 480 pixels; only a photo across the whole screen needs the large one. Data saver takes 240. */
export function picture(name: string | null | undefined, size: PhotoSize = 'small'): Art | null {
  if (!name) return null;
  if (name.startsWith('art:')) return ART[name.slice(4)] ?? null;
  if (name.startsWith('/v1/photos/')) return { uri: `${API_URL}${name}?size=${saving() ? 'tiny' : size}` };
  return name.startsWith('https://') ? { uri: name } : null;
}

import { categoryColors } from '@kiosk/design-tokens';
import { marketNow, useMarket } from '@kiosk/api-client/market';
import { FIRST_CATEGORIES, type Category, type CategoryIcon } from '@kiosk/shared-types';
import { View } from 'react-native';
import { colors } from '.';
import { t, type SharedKey } from './i18n';
import {
  Armchair,
  Beef,
  Beer,
  Carrot,
  Croissant,
  CupSoda,
  Fish,
  Flame,
  Hammer,
  Handbag,
  Laptop,
  Milk,
  PawPrint,
  Pill,
  Scissors,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
  Spool,
  Store,
  Utensils,
  Wheat,
  Wine,
  type LucideIcon,
} from './icons';

const ICONS: Record<CategoryIcon, LucideIcon> = {
  groceries: ShoppingBasket,
  kiosks: Store,
  supermarkets: ShoppingCart,
  convenience: Milk,
  restaurants: Utensils,
  pharmacy: Pill,
  gas: Flame,
  bakery: Croissant,
  butchery: Beef,
  mama_mboga: Carrot,
  fish: Fish,
  drinks: CupSoda,
  electronics: Laptop,
  fashion: Shirt,
  beauty: Sparkles,
  hardware: Hammer,
  pets: PawPrint,
  household: Armchair,
  farm: Wheat,
  wine: Wine,
  beer: Beer,
  dress: Scissors,
  fabric: Spool,
  bag: Handbag,
  other: ShoppingBag,
};
/** What a kind of shop is called. Staff name them, and the translation is used until they choose another name. */
export function categoryName(key: Category): string {
  const now = marketNow().categoryList.find((c) => c.key === key)?.label;
  const first = FIRST_CATEGORIES.find((c) => c.key === key)?.label;
  const word = `category.${key}` as SharedKey;
  const said = t(word);
  if (said !== word && (!now || now === first)) return said;
  const plain = key.replaceAll('_', ' ');
  return now ?? first ?? plain.charAt(0).toUpperCase() + plain.slice(1);
}
/** A white icon on a round patch of colour. */
export const Dot = ({ icon: Icon, color, size = 48 }: { icon: LucideIcon; color: string; size?: number }) => (
  <View
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: color,
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <Icon size={size / 2} color={colors.white} />
  </View>
);
export function CategoryDot({ category, size }: { category: Category; size?: number }) {
  const icon = useMarket().categoryList.find((c) => c.key === category)?.icon ?? 'other';
  return <Dot icon={ICONS[icon]} color={categoryColors[icon]} size={size} />;
}

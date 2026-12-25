import { categoryColors } from '@kiosk/design-tokens';
import type { Category } from '@kiosk/shared-types';
import { View } from 'react-native';
import { colors } from '.';
import {
  Armchair,
  Beef,
  Carrot,
  Croissant,
  CupSoda,
  Fish,
  Flame,
  Hammer,
  Laptop,
  Milk,
  PawPrint,
  Pill,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
  Store,
  Utensils,
  Wheat,
  type LucideIcon,
} from './icons';

const ICONS: Record<Category, LucideIcon> = {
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
  other: ShoppingBag,
};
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
export const CategoryDot = ({ category, size }: { category: Category; size?: number }) => (
  <Dot icon={ICONS[category]} color={categoryColors[category]} size={size} />
);

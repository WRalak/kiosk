import { categoryColors } from '@kiosk/design-tokens';
import type { Category } from '@kiosk/shared-types';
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
} from 'lucide-react';
import Link from 'next/link';
import { categoryLabel, count } from '@/lib/format';

/** The same icons as in the customer app. */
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
export function TopCategories({ rows }: { rows: { category: Category; orders: number }[] }) {
  const top = [...rows].sort((a, b) => b.orders - a.orders).slice(0, 5);
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-2">
        <h2>Top categories</h2>
        <Link className="link shrink-0 text-[13px]" href="/analytics/sales?days=7" prefetch={false}>
          See sales
        </Link>
      </div>
      <p className="text-[13px] text-muted">By orders in the last 7 days</p>
      {top.length ? (
        <ol className="mt-2 space-y-2">
          {top.map(({ category, orders }) => {
            const Icon = ICONS[category];
            return (
              <li key={category} className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: categoryColors[category] }}
                >
                  <Icon size={18} />
                </span>
                <span className="flex-1 font-medium">{categoryLabel(category)}</span>
                <span className="text-muted tabular-nums">{count(orders, 'order')}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-3 text-muted">No orders yet.</p>
      )}
    </section>
  );
}

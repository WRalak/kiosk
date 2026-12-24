import { adminCategories } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Act } from '@/ui/act';
import { Chip, Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Categories' };

export default async function Categories() {
  const { categories } = await load('/categories', adminCategories);
  const order = categories.map((c) => c.key);
  const hidden = categories.filter((c) => !c.shown).map((c) => c.key);
  const move = (at: number, by: number) => {
    const next = [...order];
    const [taken] = next.splice(at, 1);
    next.splice(at + by, 0, taken!);
    return next;
  };
  return (
    <>
      <Head
        title="Categories"
        note={`${categories.length - hidden.length} categories shown on the customer home screen, in this order`}
      />
      <ol className="card divide-y divide-line py-1">
        {categories.map((c, i) => (
          <li key={c.key} className="flex flex-wrap items-center gap-3 py-3">
            <span className="w-6 text-muted tabular-nums">{i + 1}</span>
            <div className="min-w-32 flex-1">
              <p className="font-bold">{c.label}</p>
              <p className="text-xs text-muted">
                {c.businesses} {c.businesses === 1 ? 'business' : 'businesses'}
              </p>
            </div>
            <Chip tone={c.shown ? 'green' : 'grey'}>{c.shown ? 'Shown' : 'Hidden'}</Chip>
            <div className="flex gap-2">
              <Act
                action="categories.set"
                label="Up"
                disabled={i === 0}
                fixed={{ order: move(i, -1), hidden }}
              />
              <Act
                action="categories.set"
                label="Down"
                disabled={i === order.length - 1}
                fixed={{ order: move(i, 1), hidden }}
              />
              <Act
                action="categories.set"
                label={c.shown ? 'Hide' : 'Show'}
                fixed={{ order, hidden: c.shown ? [...hidden, c.key] : hidden.filter((k) => k !== c.key) }}
              />
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] text-muted">
        Hiding a category takes it off the home screen. Its businesses can still be found by search.
      </p>
    </>
  );
}

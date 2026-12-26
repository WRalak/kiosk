import { CATEGORY_ICONS } from '@kiosk/shared-types';
import { adminCategories } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { z } from 'zod';
import type { FieldSpec } from '@/lib/fields';
import { load, whoAmI } from '@/lib/api';
import { count, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { CategoryDot } from '@/ui/categories';
import { Chip, Head } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Categories' };
type Row = z.output<typeof adminCategories>['categories'][number];

const icons = CATEGORY_ICONS.map((i) => [i, words(i)] as [string, string]);
const restrictedField = (value: boolean): FieldSpec => ({
  name: 'restricted',
  label: 'Has a minimum age, such as alcohol',
  type: 'checkbox',
  value,
  note: 'A shop then needs a licence that staff have checked before anybody can see it.',
});

export default async function Categories() {
  const [{ categories, mayRestrict }, { sections }] = await Promise.all([
    load('/categories', adminCategories),
    whoAmI(),
  ]);
  const order = categories.map((c) => c.key);
  const hidden = categories.filter((c) => !c.shown).map((c) => c.key);
  const mains = categories.filter((c) => !c.parent);
  const under = (key: string) => categories.filter((c) => c.parent === key);
  /** The whole order again, with this one and its neighbour changed round. */
  const swap = (one: Row, other: Row | undefined) =>
    other ? order.map((k) => (k === one.key ? other.key : k === other.key ? one.key : k)) : order;

  const line = (c: Row, i: number, beside: Row[]) => (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <CategoryDot icon={c.icon} />
      <div className="min-w-40 flex-1">
        <p className="font-bold">{c.label}</p>
        <p className="text-xs text-muted">{count(c.businesses, 'business', 'businesses')}</p>
      </div>
      {c.restricted && <Chip tone="navy">Licence needed</Chip>}
      {!c.active ? (
        <Chip>Switched off</Chip>
      ) : (
        !c.parent && <Chip tone={c.shown ? 'green' : 'grey'}>{c.shown ? 'Shown' : 'Hidden'}</Chip>
      )}
      <div className="flex flex-wrap gap-2">
        <Act
          action="categories.set"
          label="Up"
          why={i === 0 && 'It’s already first.'}
          fixed={{ order: swap(c, beside[i - 1]), hidden }}
        />
        <Act
          action="categories.set"
          label="Down"
          why={i === beside.length - 1 && 'It’s already last.'}
          fixed={{ order: swap(c, beside[i + 1]), hidden }}
        />
        {!c.parent && c.active && (
          <Act
            action="categories.set"
            label={c.shown ? 'Hide' : 'Show'}
            fixed={{ order, hidden: c.shown ? [...hidden, c.key] : hidden.filter((k) => k !== c.key) }}
          />
        )}
        <Act
          action="category.edit"
          id={c.key}
          label="Edit"
          title={`Edit ${c.label}`}
          fields={[
            { name: 'label', label: 'Name', value: c.label, max: 60 },
            { name: 'icon', label: 'Picture', type: 'select', options: icons, value: c.icon },
            // Only something with nothing under it can go under another.
            ...(under(c.key).length
              ? []
              : [
                  {
                    name: 'parent',
                    label: 'Goes under',
                    type: 'select',
                    empty: 'null',
                    options: [
                      ['', 'Nothing. It is a main category'],
                      ...mains
                        .filter((m) => m.key !== c.key)
                        .map((m) => [m.key, m.label] as [string, string]),
                    ],
                    value: c.parent ?? '',
                  } satisfies FieldSpec,
                ]),
            ...(mayRestrict ? [restrictedField(c.restricted)] : []),
            REASON,
          ]}
          yes="Save"
          done="Saved"
        />
        <Act
          action="category.edit"
          id={c.key}
          label={c.active ? 'Switch off' : 'Switch on'}
          kind={c.active ? 'red' : 'green'}
          fixed={{ active: !c.active }}
          title={c.active ? `Switch off ${c.label}?` : `Switch on ${c.label}?`}
          note={
            c.active
              ? 'No new shop can choose it and it leaves the customer app. Shops that already have it stay open and keep it.'
              : 'Shops can choose it again.'
          }
          fields={[REASON]}
        />
      </div>
    </div>
  );

  return (
    <>
      <Head
        title="Categories"
        note={`${mains.length} main categories in the order customers see them, with ${categories.length - mains.length} kinds of shop under them`}
      >
        <Act
          action="category.add"
          label="Add a category"
          kind="navy"
          title="Add a category"
          fields={[
            { name: 'label', label: 'Name', max: 60 },
            { name: 'icon', label: 'Picture', type: 'select', options: icons, value: 'other' },
            {
              name: 'parent',
              label: 'Goes under',
              type: 'select',
              empty: 'null',
              options: [
                ['', 'Nothing. It is a main category'],
                ...mains.map((m) => [m.key, m.label] as [string, string]),
              ],
            },
            ...(mayRestrict ? [restrictedField(false)] : []),
          ]}
          yes="Add it"
          done="Category added"
        />
        {sections.includes('settings') && (
          <Link className="btn btn-small" href="/settings/commission">
            Commission by category
          </Link>
        )}
      </Head>
      <ol className="space-y-3">
        {mains.map((c, i) => (
          <li key={c.key} className="card py-1">
            {line(c, i, mains)}
            {under(c.key).length > 0 && (
              <ol className="mb-2 ml-4 divide-y divide-line border-l-2 border-line pl-4">
                {under(c.key).map((s, n, beside) => (
                  <li key={s.key}>{line(s, n, beside)}</li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] text-muted">
        Hiding a category takes it off the home screen in this country. Its businesses can still be found by
        search. Switching it off is for every country.
      </p>
    </>
  );
}

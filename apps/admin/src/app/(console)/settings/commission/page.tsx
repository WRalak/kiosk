import { CATEGORIES } from '@kiosk/shared-types';
import { adminSettings } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { categoryLabel } from '@/lib/format';
import { Act } from '@/ui/act';
import { Head } from '@/ui/parts';
import { REASON } from '@/ui/record';
import { Rules } from '@/ui/rules';

export const metadata: Metadata = { title: 'Commission' };

export default async function Commission() {
  const s = await load('/settings', adminSettings);
  return (
    <>
      <Head
        title="Commission"
        note="Charged on the item total of delivered orders, never on delivery. Orders keep the rate they were placed with."
      >
        <Act
          action="commission.add"
          label="Change a category’s rate"
          kind="navy"
          title="Change a category’s rate"
          note="Businesses with a rate of their own keep it. Give one business its own rate from its page."
          fields={[
            {
              name: 'category',
              label: 'Category',
              type: 'select',
              options: CATEGORIES.map((c) => [c.key, c.label]),
            },
            { name: 'pct', label: 'Commission (%)', type: 'number' },
            {
              name: 'kind',
              label: 'Kind',
              type: 'select',
              options: [
                ['standard', 'Standard'],
                ['promotional', 'Promotional (introductory)'],
              ],
            },
            {
              name: 'effectiveFrom',
              label: 'Starts',
              type: 'datetime',
              empty: 'omit',
              note: 'Leave empty to start now.',
            },
            {
              name: 'effectiveTo',
              label: 'Ends',
              type: 'datetime',
              when: { name: 'kind', is: ['promotional'] },
            },
            { ...REASON, name: 'note', label: 'Why' },
          ]}
          done="Rate saved"
        />
      </Head>
      <ul className="mb-4 flex flex-wrap gap-2">
        {s.commission.byCategory.map((c) => (
          <li key={c.category} className="rounded-xl border border-line bg-white px-3 py-2">
            {categoryLabel(c.category)} <strong className="ml-1 tabular-nums">{c.pct}%</strong>
          </li>
        ))}
      </ul>
      <Rules rules={s.commission.rules} empty="Launch rates are in use." />
    </>
  );
}

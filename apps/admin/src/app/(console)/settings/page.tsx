import {
  ADMIN_ACCESS,
  ADMIN_ROLES,
  ADMIN_ROLE_LABELS,
  ADMIN_SECTIONS,
  CATEGORIES,
  COUNTRIES,
  COUNTRY_CODES,
} from '@kiosk/shared-types';
import { adminSettings, adminStaff } from '@kiosk/validation';
import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ABOUT } from '@/lib/config';
import { categoryLabel, date, ksh, roleLabel, SECTIONS, when } from '@/lib/format';
import { Act } from '@/ui/act';
import { Margins } from '@/ui/margins';
import { Chip, Head, Section, Table, Who } from '@/ui/parts';
import { Rules } from '@/ui/rules';

export const metadata: Metadata = { title: 'Settings' };
const roles = ADMIN_ROLES.map((r) => [r, ADMIN_ROLE_LABELS[r]] as [string, string]);
const RULES = [
  'Only a Super Admin can change rates, rules and staff.',
  'Every change is kept with who made it and when it starts. Orders keep the rates they were placed with.',
  'Orders are marked paid only when the payment provider confirms it to our server.',
  'A delivery that loses money is refused unless the promotional subsidy covers it.',
  'Payouts are never sent without a person’s approval.',
  'A session ends after 8 hours. Five wrong attempts lock an account for 15 minutes.',
];

export default async function Settings() {
  const [s, { staff }] = await Promise.all([load('/settings', adminSettings), load('/staff', adminStaff)]);
  return (
    <>
      <Head title="Settings" note="Rates, rules, staff and what each role can open">
        <Link className="btn btn-small" href="/settings/countries">
          Countries
        </Link>
      </Head>
      <Section title="Rates and rules">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {s.configs.map((c) => {
            const now = c.history.find((h) => h.state === 'in_force');
            const next = c.history.filter((h) => h.state === 'scheduled').length;
            const on = (c.value as { on?: boolean }).on;
            return (
              <Link
                key={c.key}
                href={`/settings/prices/${c.key}`}
                className="card block hover:border-navy-mid"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-head text-base font-extrabold">{c.label}</span>
                  {on !== undefined && <Chip tone={on ? 'green' : 'grey'}>{on ? 'On' : 'Off'}</Chip>}
                </span>
                <span className="mt-1 block text-[13px] text-muted">{ABOUT[c.key]}</span>
                <span className="mt-2 block text-xs text-muted">
                  {now ? `Set by ${now.by} on ${date(now.effectiveFrom)}` : 'Launch values'}
                  {next > 0 && ` · ${next} scheduled`}
                </span>
              </Link>
            );
          })}
        </div>
      </Section>
      <Section
        title="What each delivery makes"
        note="Customer’s fee less rider pay, processing and running costs, at the prices in force."
        action={
          <Link className="btn btn-small" href="/settings/prices/deliveryMargin">
            Set the margin and subsidy
          </Link>
        }
      >
        {s.margins.refused.length > 0 && (
          <p role="alert" className="card mb-4 border-red bg-red-tint font-semibold text-red">
            {`KIOSK is refusing these deliveries because they lose money and no subsidy covers them: ${s.margins.refused.join('; ')}.`}
          </p>
        )}
        <Margins rows={s.margins.rows} refused={s.margins.refused} />
        <p className="mt-2 text-[13px] text-muted">
          {s.margins.subsidy.on
            ? `Subsidy used this ${s.margins.subsidy.period}: ${ksh(s.margins.subsidy.used)} of ${ksh(s.margins.subsidy.budget)}, at most ${ksh(s.margins.subsidy.maxPerOrder)} an order.`
            : 'The promotional subsidy is off.'}
        </p>
      </Section>
      <Section
        title="Commission"
        note="Charged on the item total of delivered orders, never on delivery."
        action={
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
              { name: 'note', label: 'Why', empty: 'omit', max: 200 },
            ]}
            done="Rate saved"
          />
        }
      >
        <ul className="mb-4 flex flex-wrap gap-2">
          {s.commission.byCategory.map((c) => (
            <li key={c.category} className="rounded-xl border border-line bg-white px-3 py-2">
              {categoryLabel(c.category)} <strong className="ml-1 tabular-nums">{c.pct}%</strong>
            </li>
          ))}
        </ul>
        <Rules rules={s.commission.rules} empty="Launch rates are in use." />
      </Section>
      <Section
        title="Staff"
        action={
          <Act
            action="staff.add"
            label="Add staff"
            kind="navy"
            title="Add staff"
            fields={[
              { name: 'name', label: 'Name', max: 80 },
              { name: 'email', label: 'Work email', max: 254 },
              { name: 'role', label: 'Role', type: 'select', options: roles, value: 'support' },
            ]}
          />
        }
      >
        <Table
          cols={['Name', 'Role', 'Countries', 'Last active', 'Status', '']}
          count={staff.length}
          empty="No staff."
        >
          {staff.map((p) => (
            <tr key={p.id}>
              <td>
                <Who name={p.name} note={p.email} />
              </td>
              <td>{roleLabel(p.role)}</td>
              <td>{p.role === 'super_admin' ? 'All' : p.countries.join(', ')}</td>
              <td>{p.lastActive ? when(p.lastActive) : 'Never'}</td>
              <td>
                <Chip tone={p.active ? 'green' : 'grey'}>{p.active ? 'Active' : 'Closed'}</Chip>
              </td>
              <td>
                {p.you ? (
                  <p className="text-right text-muted">You</p>
                ) : (
                  <div className="flex justify-end gap-2">
                    <Act
                      action="staff.set"
                      id={p.id}
                      label="Change"
                      title={`Change ${p.name}`}
                      note="They’re signed out and sign in again with the new role."
                      fields={[
                        { name: 'role', label: 'Role', type: 'select', options: roles, value: p.role },
                        { name: 'active', label: 'Can sign in', type: 'checkbox', value: p.active },
                      ]}
                    />
                    {p.role !== 'super_admin' && (
                      <Act
                        action="staff.countries"
                        id={p.id}
                        label="Countries"
                        title={`Where does ${p.name} work?`}
                        note="They see and change only these countries. They’re signed out now."
                        fields={[
                          {
                            name: 'countries',
                            label: 'Countries',
                            type: 'many',
                            options: COUNTRY_CODES.map((c) => [c, COUNTRIES[c].name]),
                            value: p.countries,
                          },
                        ]}
                      />
                    )}
                    <Act
                      action="staff.reset"
                      id={p.id}
                      label="New password"
                      title={`New sign-in for ${p.name}?`}
                      note="Their old password and authenticator key stop working now."
                      yes="Make new sign-in"
                    />
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="What each role can open" note="Checked by the server on every page and every request.">
        <Table
          cols={['Section', ...ADMIN_ROLES.map((r) => ADMIN_ROLE_LABELS[r])]}
          count={ADMIN_SECTIONS.length}
          empty=""
        >
          {ADMIN_SECTIONS.map((section) => (
            <tr key={section}>
              <td className="font-semibold">{SECTIONS[section].label}</td>
              {ADMIN_ROLES.map((r) => (
                <td key={r}>
                  {ADMIN_ACCESS[r].includes(section) ? (
                    <Check size={17} className="text-green" aria-label="Yes" />
                  ) : (
                    <span className="text-muted" aria-label="No">
                      –
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Platform rules">
        <ul className="card list-disc space-y-1.5 pl-9">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Section>
    </>
  );
}

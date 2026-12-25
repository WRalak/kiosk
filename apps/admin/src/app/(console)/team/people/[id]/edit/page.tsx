import { COUNTRIES, type CountryCode } from '@kiosk/shared-types';
import { adminStaffMember, roleChoices } from '@kiosk/validation';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { load, whoAmI } from '@/lib/api';
import { PageForm } from '@/ui/page-form';
import { Head, Section } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Edit administrator' };

export default async function EditPerson({ params }: PageProps<'/team/people/[id]/edit'>) {
  const { id } = await params;
  const [me, p, { roles }] = await Promise.all([
    whoAmI(),
    load(`/staff/${id}`, adminStaffMember),
    load('/team/roles', roleChoices),
  ]);
  if (!p.may.update && !p.may.countries) forbidden();
  const back = `/team/people/${p.id}`;
  const others = roles.filter((r) => r.may && r.role !== p.role);
  return (
    <>
      <Head title={`Edit ${p.name}`} note={p.email} />
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        {p.may.update && (
          <Section title="Details">
            <PageForm
              action="staff.edit"
              id={p.id}
              goTo={back}
              label="Save details"
              done="Saved"
              note="With a new email they’re signed out, and sign in with that one."
              fields={[
                { name: 'name', label: 'Full name', value: p.name, max: 80 },
                { name: 'email', label: 'Work email', value: p.email, max: 254 },
                {
                  name: 'phone',
                  label: 'Phone',
                  value: p.phone ? `+${p.phone}` : '',
                  empty: 'null',
                  max: 20,
                  note: 'Leave it empty to remove it.',
                },
                REASON,
              ]}
            />
          </Section>
        )}
        <div>
          {p.may.update && others.length > 0 && (
            <Section title="Role" note={`${p.roleName} now`}>
              <PageForm
                action="staff.role"
                id={p.id}
                goTo={back}
                label="Change role"
                done="Role changed. They’re signed out."
                note="Needs a second person. Once approved they’re signed out, and come back with the new role."
                fields={[
                  {
                    name: 'role',
                    label: 'New role',
                    type: 'select',
                    options: [['', 'Choose one'], ...others.map((r): [string, string] => [r.role, r.name])],
                  },
                  REASON,
                ]}
              />
            </Section>
          )}
          {p.may.countries && (
            <Section title="Countries" note="They see and change only these. Saving signs them out.">
              <PageForm
                action="staff.countries"
                id={p.id}
                goTo={back}
                label="Save countries"
                done="Saved. They’re signed out."
                fields={[
                  {
                    name: 'countries',
                    label: 'Works in',
                    type: 'many',
                    options: me.countries.map((c: CountryCode) => [c, COUNTRIES[c].name]),
                    value: p.countries,
                  },
                ]}
              />
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

import { ADMIN_ROLES, ADMIN_ROLE_LABELS, COUNTRIES, COUNTRY_CODES } from '@kiosk/shared-types';
import { adminStaff } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { roleLabel, when } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Head, Table, Who } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Staff' };
const roles = ADMIN_ROLES.map((r) => [r, ADMIN_ROLE_LABELS[r]] as [string, string]);

export default async function Staff() {
  const { staff } = await load('/staff', adminStaff);
  const owners = staff.filter((p) => p.active && p.role === 'super_admin').length;
  return (
    <>
      <Head
        title="Staff"
        note="A session ends after 8 hours. Five wrong attempts lock an account for 15 minutes."
      >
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
      </Head>
      {owners < 2 && (
        <p role="alert" className="card mb-5 border-orange bg-orange-tint font-semibold">
          There is one Super Admin. Price changes and new roles need two people, so add a second one.
        </p>
      )}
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
            <td>
              {p.lastActive ? when(p.lastActive) : 'Never'}
              {p.sessions.map((s) => (
                <div key={s.since} className="text-xs whitespace-nowrap text-muted">
                  {`Signed in since ${when(s.since)}${s.ip ? ` from ${s.ip}` : ''}`}
                </div>
              ))}
            </td>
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
                      REASON,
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
                    fields={[REASON]}
                  />
                  <Act
                    action="staff.signout"
                    id={p.id}
                    label="Sign out"
                    title={`Sign ${p.name} out everywhere?`}
                    note="They can sign in again with their password and code."
                    fields={[REASON]}
                    done="Signed out"
                  />
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

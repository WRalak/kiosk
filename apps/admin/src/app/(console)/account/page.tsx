import type { Metadata } from 'next';
import { whoAmI } from '@/lib/api';
import { roleLabel, SECTIONS } from '@/lib/format';
import { Act } from '@/ui/act';
import { Facts, Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Your account' };

export default async function Account() {
  const me = await whoAmI();
  return (
    <>
      <Head title="Your account" />
      <div className="card max-w-xl">
        <Facts
          rows={[
            ['Name', me.name],
            ['Email', me.email],
            ['Role', roleLabel(me.role)],
            ['You can open', me.sections.map((s) => SECTIONS[s].label).join(', ')],
          ]}
        />
        <div className="mt-4">
          <Act
            action="me.password"
            label="Change password"
            kind="navy"
            title="Change password"
            note="Your other sessions are signed out."
            fields={[
              { name: 'current', label: 'Password now', type: 'password' },
              { name: 'next', label: 'New password', type: 'password', note: 'At least 12 characters.' },
            ]}
            done="Password changed"
          />
        </div>
      </div>
    </>
  );
}

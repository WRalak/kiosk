import { adminTeam, roleChoices } from '@kiosk/validation';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { load, whoAmI } from '@/lib/api';
import { NewPerson } from '@/ui/new-person';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Add an administrator' };

export default async function NewAdministrator() {
  const [me, team, { roles }] = await Promise.all([
    whoAmI(),
    load('/team', adminTeam),
    load('/team/roles', roleChoices),
  ]);
  if (!me.powers.includes('admins_create')) forbidden();
  return (
    <>
      <Head
        title="Add an administrator"
        note="Give the role with the least they need. You can change it later. You only see roles you may give."
      />
      <NewPerson roles={roles.filter((r) => r.may)} countries={me.countries} email={team.email} />
    </>
  );
}

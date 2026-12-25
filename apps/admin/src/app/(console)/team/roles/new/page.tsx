import { adminPermissions } from '@kiosk/validation';
import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { load, whoAmI } from '@/lib/api';
import { NewRole } from '@/ui/access';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Make a role' };

export default async function MakeRole() {
  const [me, { roles }] = await Promise.all([whoAmI(), load('/permissions', adminPermissions)]);
  if (!me.powers.includes('staff')) forbidden();
  return (
    <>
      <Head
        title="Make a role"
        note="Tick as little as the work needs. Nobody has the role until you give it to them."
      />
      <NewRole from={roles.filter((r) => r.role !== 'super_admin')} />
    </>
  );
}

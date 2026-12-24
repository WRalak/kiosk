import { adminPermissions } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { Access } from '@/ui/access';
import { Head } from '@/ui/parts';

export const metadata: Metadata = { title: 'Permissions' };

export default async function Permissions() {
  const { roles } = await load('/permissions', adminPermissions);
  return (
    <>
      <Head
        title="Permissions"
        note="Checked by the server on every page and request. Greyed boxes can never be given to that role."
      />
      <div className="space-y-4">
        {roles.map((r) => (
          <Access key={`${r.role}-${r.changed?.at ?? ''}`} role={r} />
        ))}
      </div>
    </>
  );
}

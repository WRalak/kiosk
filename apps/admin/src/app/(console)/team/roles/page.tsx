import { DASHBOARD, DASHBOARDS } from '@kiosk/shared-types';
import { adminPermissions } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { count, when } from '@/lib/format';
import { Access } from '@/ui/access';
import { Act } from '@/ui/act';
import { Chip, Head } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Roles and permissions' };

export default async function Roles() {
  const [me, { roles }] = await Promise.all([whoAmI(), load('/permissions', adminPermissions)]);
  const may = me.powers.includes('staff');
  return (
    <>
      <Head
        title="Roles and permissions"
        note="The server checks these on every page and request. Open a role to see or change what it may do."
      >
        {may && (
          <Link className="btn btn-navy" href="/team/roles/new">
            Make a role
          </Link>
        )}
      </Head>
      <div className="space-y-3">
        {roles.map((r) => (
          <details key={`${r.role}-${r.changed?.at ?? ''}`} className="card">
            <summary className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="inline">{r.name}</h2>
              {!r.builtIn && <Chip tone="navy">Your own</Chip>}
              {r.waiting && <Chip tone="yellow">A change is waiting for approval</Chip>}
              <span className="text-[13px] text-muted">
                {`${count(r.people, 'person', 'people')} · ${DASHBOARD[r.dashboard].title} · opens ${r.sections.length}, changes ${r.manage.length}, ${count(r.powers.length, 'action')}`}
              </span>
              {r.note && <span className="w-full text-[13px] text-muted">{r.note}</span>}
            </summary>
            <div className="mt-4 border-t border-line pt-4">
              {r.changed && (
                <p className="mb-3 text-[13px] text-muted">
                  {`Last changed by ${r.changed.by}, ${when(r.changed.at)}: ${r.changed.reason}`}
                </p>
              )}
              {!r.builtIn && may && (
                <div className="mb-4 flex gap-2">
                  <Act
                    action="role.rename"
                    id={r.role}
                    label="Name and dashboard"
                    title={`Change ${r.name}`}
                    fields={[
                      { name: 'name', label: 'Name', value: r.name, max: 40 },
                      { name: 'note', label: 'What it’s for', value: r.note, max: 160, empty: 'omit' },
                      {
                        name: 'dashboard',
                        label: 'Dashboard',
                        type: 'select',
                        options: DASHBOARDS.map((d) => [d, DASHBOARD[d].title]),
                        value: r.dashboard,
                      },
                    ]}
                    done="Saved"
                  />
                  <Act
                    action="role.retire"
                    id={r.role}
                    label="Retire"
                    kind="red"
                    title={`Retire ${r.name}?`}
                    note="Only once nobody has it. It leaves the list, and stays in the audit log."
                    fields={[REASON]}
                    done="Retired"
                  />
                </div>
              )}
              <Access role={r} editable={may} />
            </div>
          </details>
        ))}
      </div>
    </>
  );
}

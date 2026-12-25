import { adminTeam } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { count, when, whole } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Head, Section, Table } from '@/ui/parts';
import { Activity, SignIns } from '@/ui/team';

export const metadata: Metadata = { title: 'Admin overview' };

export default async function Team() {
  const [me, d] = await Promise.all([whoAmI(), load('/team', adminTeam)]);
  const owners = d.roles.find((r) => r.role === 'super_admin')?.people ?? 0;
  return (
    <>
      <Head title="Administration" note="Who runs KIOSK, what they may do, and what they did">
        {me.powers.includes('admins_create') && (
          <Link className="btn btn-navy" href="/team/people/new">
            Add an administrator
          </Link>
        )}
      </Head>
      {owners < 2 && (
        <p role="status" className="card mb-5 border-orange bg-orange-tint font-semibold">
          There is one Super Admin. Roles, prices and deletions need two people, so add a second one.
        </p>
      )}
      {!d.email && (
        <p className="card mb-5 text-muted">
          KIOSK can’t send email yet. Invitations and password links are shown here for you to pass on. A
          developer turns email on with <code>SMTP_URL</code>, <code>MAIL_FROM</code> and{' '}
          <code>ADMIN_URL</code>.
        </p>
      )}
      <Tiles
        rows={[
          ['Administrators', whole(d.total), '/team/people'],
          ['Active', whole(d.active), '/team/people?status=active'],
          ['Pending invitations', whole(d.invitations), '/team/invitations'],
          [
            'Suspended',
            whole(d.suspended),
            '/team/people?status=suspended',
            count(d.deactivated, 'more is', 'more are') + ' deactivated',
          ],
          ['Signed in now', whole(d.signedIn), '/team/sessions'],
          ['Waiting for approval', whole(d.waiting), '/requests', 'About the team'],
          ['Refused sign-ins', whole(d.failedToday), '/team/sign-ins?view=failed', 'In the last 24 hours'],
          ['Locked now', whole(d.locked.length), undefined, 'After 5 wrong tries'],
        ]}
      />
      {d.locked.length > 0 && (
        <Section title="Locked now" note="Each opens again by itself after 15 minutes.">
          <Table cols={['Who', 'Role', 'Until']} count={d.locked.length} empty="">
            {d.locked.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link className="link" href={`/team/people/${u.id}`}>
                    {u.name}
                  </Link>
                </td>
                <td>{u.role}</td>
                <td>{when(u.until)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
      <Section
        title="Sign-ins to check"
        note="The last 7 days. A new address or wrong tries can be innocent: ask the person."
      >
        <SignIns rows={d.odd} />
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-[2fr_1fr]">
        <Section title="Lately" note="Changes to the team, from the audit log">
          <Activity rows={d.recent} />
        </Section>
        <Section title="Active, by role">
          <Table cols={['Role', '#People']} count={d.roles.length} empty="Nobody.">
            {d.roles.map((r) => (
              <tr key={r.role}>
                <td>
                  <Link className="link" href={`/team/people?role=${r.role}`}>
                    {r.name}
                  </Link>
                </td>
                <td className="num">{whole(r.people)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

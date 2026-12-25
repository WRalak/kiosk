import { adminSecurity } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { roleLabel, when, whole } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Chip, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Security' };

export default async function Security() {
  const [me, s] = await Promise.all([whoAmI(), load('/security', adminSecurity)]);
  return (
    <>
      <Head title="Security" note={`The last ${s.days} days, for customers, shops, riders and staff`}>
        {me.sections.includes('settings') && (
          <Link className="btn btn-small" href="/settings/staff">
            Admin users
          </Link>
        )}
      </Head>
      {!s.code && (
        <p role="alert" className="card mb-5 border-orange bg-orange-tint font-semibold">
          Staff sign in here without an authenticator code. That is for a developer’s own computer only.
        </p>
      )}
      <Tiles
        rows={[
          ['Codes sent to phones', whole(s.signIns.sent)],
          ['Signed in', whole(s.signIns.verified)],
          ['Wrong codes', whole(s.signIns.wrong)],
          ['Refused', whole(s.signIns.refused)],
        ]}
      />
      <Section title="Staff accounts">
        <Table
          cols={['Name', 'Role', '#Signed in on', '#Wrong tries', 'Status']}
          count={s.staff.length}
          empty="None."
        >
          {s.staff.map((u) => (
            <tr key={u.id}>
              <td>
                <span className="font-semibold">{u.name}</span>
                <span className="block text-xs text-muted">{u.email}</span>
              </td>
              <td>{roleLabel(u.role)}</td>
              <td className="num">{whole(u.sessions)}</td>
              <td className="num">{whole(u.wrongTries)}</td>
              <td>
                {!u.active ? (
                  <Chip>Switched off</Chip>
                ) : u.lockedUntil ? (
                  <Chip tone="red">Locked until {when(u.lockedUntil)}</Chip>
                ) : u.settingUp ? (
                  <Chip tone="yellow">Not set up yet</Chip>
                ) : (
                  <Chip tone="green">Active</Chip>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section title="Refused or failed staff actions" note="From the audit log">
          <Table cols={['When', 'Who', 'What']} count={s.denied.length} empty="None.">
            {s.denied.map((d, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{when(d.at)}</td>
                <td className="break-all">{d.actor}</td>
                <td>
                  {d.action}
                  <span className="block text-xs text-muted">{d.target}</span>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <div>
          <Section title="Why sign-ins were refused">
            <Table cols={['Reason', '#Times']} count={s.reasons.length} empty="None were refused.">
              {s.reasons.map((r) => (
                <tr key={r.reason}>
                  <td>{r.reason}</td>
                  <td className="num">{whole(r.count)}</td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section
            title="Staff signed in from a new address"
            note="Phone networks change addresses often, so this alone means little."
          >
            <Table cols={['When', 'Who']} count={s.newPlaces.length} empty="None.">
              {s.newPlaces.map((n, i) => (
                <tr key={i}>
                  <td className="whitespace-nowrap">{when(n.at)}</td>
                  <td className="break-all">{n.actor}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      </div>
    </>
  );
}

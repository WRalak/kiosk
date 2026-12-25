import { ADMIN_POWER_LABELS, COUNTRIES } from '@kiosk/shared-types';
import { adminStaffMember } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { date, search, SECTIONS, when } from '@/lib/format';
import { Chip, Facts, Head, Section, Table } from '@/ui/parts';
import { Activity, EndSession, SignIns, StaffActions, Status } from '@/ui/team';

export const metadata: Metadata = { title: 'Administrator' };

export default async function Person({ params }: PageProps<'/team/people/[id]'>) {
  const { id } = await params;
  const p = await load(`/staff/${id}`, adminStaffMember);
  const looks = p.sections.filter((s) => !p.manage.includes(s));
  const list = (sections: typeof p.sections) =>
    sections.map((s) => SECTIONS[s].label).join(', ') || 'Nothing';
  return (
    <>
      <Head title={p.name} note={p.email}>
        <StaffActions p={p} all />
      </Head>
      {p.waiting.length > 0 && (
        <p className="card mb-5 border-orange bg-orange-tint font-semibold">
          Waiting for a second person: {p.waiting.map((w) => w.title).join('; ')}.{' '}
          <Link className="link" href="/requests">
            Open pending approvals
          </Link>
        </p>
      )}
      <div className="mb-7 grid items-start gap-5 lg:grid-cols-2">
        <section className="card" aria-label="Account">
          <Facts
            rows={[
              ['Status', <Status key="s" p={p} />],
              ...(p.status !== 'active' && p.statusAt
                ? [['Since', `${when(p.statusAt)}. ${p.statusNote ?? ''}`] as [string, string]]
                : []),
              ['Role', p.roleName],
              ['Phone', p.phone ? `+${p.phone}` : '–'],
              [
                'Works in',
                p.role === 'super_admin'
                  ? 'Every country'
                  : p.countries.map((c) => COUNTRIES[c].name).join(', '),
              ],
              ['Last sign-in', p.lastSignIn ? when(p.lastSignIn) : 'Never'],
              ['Created', date(p.createdAt)],
              ['Invited by', p.invitedBy ?? '–'],
            ]}
          />
        </section>
        <section className="card" aria-label="What this role may do">
          <h2>What {p.you ? 'you' : 'they'} may do</h2>
          <p className="mb-2 text-[13px] text-muted">
            From the role {p.roleName}. Nobody has permissions of their own.
          </p>
          {p.role === 'super_admin' ? (
            <p>Everything.</p>
          ) : (
            <Facts
              rows={[
                ['Open and change', list(p.manage)],
                ['Only look at', list(looks)],
                ['Actions', p.powers.map((x) => ADMIN_POWER_LABELS[x]).join(', ') || 'None'],
              ]}
            />
          )}
        </section>
      </div>
      <Section title="Signed in now">
        <Table
          cols={['Since', 'Last seen', 'Browser', 'Address', '']}
          count={p.sessions.length}
          empty="Not signed in anywhere."
        >
          {p.sessions.map((s) => (
            <tr key={s.id}>
              <td className="whitespace-nowrap">{when(s.since)}</td>
              <td className="whitespace-nowrap">{s.seen ? when(s.seen) : '–'}</td>
              <td>{s.device ?? '–'}</td>
              <td>{s.ip ?? '–'}</td>
              <td className="text-right">
                {s.current ? (
                  <Chip tone="green">This browser</Chip>
                ) : (
                  (p.may.suspend || p.you) && <EndSession id={s.id} name={p.name} />
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Sign-ins"
        note="The last 15, with refused ones"
        action={
          <Link className="link" href={`/team/sign-ins?person=${p.id}`}>
            All of them
          </Link>
        }
      >
        <SignIns rows={p.signIns} people={false} />
      </Section>
      <Section
        title={p.you ? 'What you did' : 'What they did'}
        action={
          <Link className="link" href={`/audit${search({ actor: p.email })}`}>
            In the audit log
          </Link>
        }
      >
        <Activity rows={p.activity} who={false} />
      </Section>
      <Section title="What was done to this account">
        <Activity rows={p.changes} />
      </Section>
    </>
  );
}

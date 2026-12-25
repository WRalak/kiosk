import type { Administrator, adminSignInList, adminTeam } from '@kiosk/validation';
import Link from 'next/link';
import type { z } from 'zod';
import { tone, when, words } from '@/lib/format';
import { Act } from './act';
import { Chip, Table } from './parts';
import { REASON } from './record';

export const Status = ({ p }: { p: Administrator }) => (
  <span className="inline-flex flex-wrap gap-1">
    <Chip tone={tone(p.status)}>{words(p.status)}</Chip>
    {p.lockedUntil && <Chip tone="red">Locked until {when(p.lockedUntil)}</Chip>}
    {p.status === 'active' && !p.authenticator && <Chip tone="yellow">Not set up yet</Chip>}
  </span>
);

/** What can be done to an account. The API says which of these this person may use. */
export const StaffActions = ({ p, all = false }: { p: Administrator; all?: boolean }) => {
  if (p.you) return <span className="text-muted">You</span>;
  if (p.status === 'deleted') return null;
  const off = p.status !== 'active';
  return (
    <div className={`flex gap-2 ${all ? 'flex-wrap' : 'justify-end'}`}>
      {p.may.update && (
        <Link className="btn btn-small" href={`/team/people/${p.id}/edit`} prefetch={false}>
          Edit
        </Link>
      )}
      {p.may.suspend && !off && (
        <Act
          action="staff.status"
          id={p.id}
          label="Suspend"
          kind={all ? 'plain' : 'red'}
          fixed={{ status: 'suspended' }}
          title={`Suspend ${p.name}?`}
          note="They’re signed out now and can’t sign in. Letting them back in needs a second person."
          fields={[REASON]}
          yes="Suspend now"
          done="Suspended and signed out"
        />
      )}
      {p.may.suspend && off && (
        <Act
          action="staff.status"
          id={p.id}
          label="Restore"
          kind="green"
          fixed={{ status: 'active' }}
          title={`Let ${p.name} back in?`}
          note={`They come back as ${p.roleName}, with the password and authenticator they had.`}
          fields={[REASON]}
          done="They can sign in again"
        />
      )}
      {all && p.may.update && !off && (
        <Act
          action="staff.reset"
          id={p.id}
          label="Require a new password"
          title={`New password for ${p.name}?`}
          note="Their password stops working and they’re signed out now. They get a link to choose a new one, for 24 hours."
          yes="Make the link"
          fields={[
            {
              name: 'authenticator',
              label: 'A new authenticator too',
              type: 'checkbox',
              note: 'For a lost or stolen phone. Be sure you’re speaking to them first. Without this, the link also asks for their code.',
            },
            REASON,
          ]}
        />
      )}
      {all && p.may.suspend && p.signedIn && (
        <Act
          action="staff.signout"
          id={p.id}
          label="Sign out everywhere"
          title={`Sign ${p.name} out everywhere?`}
          note="They can sign in again with their password and code."
          fields={[REASON]}
          done="Signed out"
        />
      )}
      {all && p.may.suspend && p.status !== 'deactivated' && (
        <Act
          action="staff.status"
          id={p.id}
          label="Deactivate"
          fixed={{ status: 'deactivated' }}
          title={`Deactivate ${p.name}?`}
          note="For someone who has left. They’re signed out now. The account and its history stay."
          fields={[REASON]}
          yes="Deactivate now"
          done="Deactivated"
        />
      )}
      {all && p.may.delete && (
        <Act
          action="staff.delete"
          id={p.id}
          label="Delete"
          kind="red"
          title={`Delete ${p.name}?`}
          note="Needs a second person. Their password, key and phone number are removed for good. Their name stays in the audit log."
          fields={[REASON]}
          yes="Delete"
          done="Deleted"
        />
      )}
    </div>
  );
};

type SignIn = z.output<typeof adminSignInList>['rows'][number];
export const SignIns = ({ rows, people = true }: { rows: SignIn[]; people?: boolean }) => (
  <Table
    cols={['When', ...(people ? ['Who'] : []), 'Result', 'Browser', 'Address', 'Stands out']}
    count={rows.length}
    empty="No sign-ins here."
  >
    {rows.map((s) => (
      <tr key={s.id}>
        <td className="whitespace-nowrap">{when(s.at)}</td>
        {people && (
          <td className="break-all">
            {s.person ? (
              <Link className="link" href={`/team/people/${s.person}`} prefetch={false}>
                {s.name ?? s.email}
              </Link>
            ) : (
              <span>{s.email}</span>
            )}
            <span className="block text-xs text-muted">{s.person ? s.email : 'Not an administrator'}</span>
          </td>
        )}
        <td>
          <Chip tone={s.ok ? 'green' : 'red'}>{s.ok ? 'Signed in' : 'Refused'}</Chip>
          {s.reason && <span className="ml-2 text-[13px]">{words(s.reason)}</span>}
        </td>
        <td>{s.device ?? '–'}</td>
        <td>{s.ip ?? '–'}</td>
        <td>{s.odd ? <Chip tone="orange">{s.odd}</Chip> : '–'}</td>
      </tr>
    ))}
  </Table>
);

type Row = z.output<typeof adminTeam>['recent'][number];
export const Activity = ({ rows, who = true }: { rows: Row[]; who?: boolean }) => (
  <Table
    cols={['When', ...(who ? ['Who'] : []), 'What', 'About', 'Reason']}
    count={rows.length}
    empty="Nothing yet."
  >
    {rows.map((r) => (
      <tr key={r.id}>
        <td className="whitespace-nowrap">{when(r.at)}</td>
        {who && <td className="break-all">{r.actor}</td>}
        <td>
          {r.action}
          {r.outcome !== 'ok' && (
            <span className="ml-2">
              <Chip tone="red">{words(r.outcome)}</Chip>
            </span>
          )}
        </td>
        <td className="break-all">{r.target}</td>
        <td className="text-muted">{r.reason ?? '–'}</td>
      </tr>
    ))}
  </Table>
);

export const EndSession = ({ id, name }: { id: string; name: string }) => (
  <Act
    action="session.end"
    id={id}
    label="End"
    title={`End this session of ${name}?`}
    note="That browser is signed out now. Their other browsers stay signed in."
    fields={[REASON]}
    done="Session ended"
  />
);

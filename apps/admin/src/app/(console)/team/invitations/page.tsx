import { adminInvitations } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { listQuery, search, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Filters, Head, Pager, Table, Who } from '@/ui/parts';
import { REASON } from '@/ui/record';

export const metadata: Metadata = { title: 'Invitations' };

export default async function Invitations({ searchParams }: PageProps<'/team/invitations'>) {
  const query = listQuery(await searchParams, 'pending');
  const [me, d] = await Promise.all([whoAmI(), load(`/invitations${search(query)}`, adminInvitations)]);
  return (
    <>
      <Head
        title="Invitations"
        note={`Each link works once, for 72 hours. ${d.email ? 'KIOSK emails it.' : 'KIOSK can’t send email yet, so you pass the link on yourself.'}`}
      >
        {me.powers.includes('admins_create') && (
          <Link className="btn btn-navy" href="/team/people/new">
            Invite someone
          </Link>
        )}
      </Head>
      <Filters
        path="/team/invitations"
        query={query}
        placeholder="Name or email"
        views={[
          ['pending', 'Pending'],
          ['expired', 'Expired'],
          ['accepted', 'Accepted'],
          ['revoked', 'Cancelled'],
          ['every', 'All'],
        ]}
      />
      <Table
        cols={['Who', 'Role', 'Invited by', 'Sent', 'Works until', 'Status', '']}
        count={d.rows.length}
        empty="No invitations here."
      >
        {d.rows.map((i) => (
          <tr key={i.id}>
            <td>
              <Who name={i.name} note={i.email} {...(i.person && { href: `/team/people/${i.person}` })} />
            </td>
            <td>{i.roleName}</td>
            <td>{i.invitedBy}</td>
            <td className="whitespace-nowrap">
              {when(i.sentAt)}
              {i.sent > 1 && <span className="block text-xs text-muted">{i.sent} times</span>}
            </td>
            <td className="whitespace-nowrap">{i.status === 'pending' ? when(i.expiresAt) : '–'}</td>
            <td>
              <Chip tone={tone(i.status)}>{i.status === 'revoked' ? 'Cancelled' : words(i.status)}</Chip>
            </td>
            <td>
              {i.may && (
                <div className="flex justify-end gap-2">
                  <Act
                    action="invite.resend"
                    id={i.id}
                    label="Send again"
                    title={`Send ${i.name} a new link?`}
                    note="The link they have stops working. The new one works for 72 hours."
                    yes="Make a new link"
                  />
                  <Act
                    action="invite.revoke"
                    id={i.id}
                    label="Cancel it"
                    kind="red"
                    title={`Cancel the invitation of ${i.name}?`}
                    note="Its link stops working now."
                    fields={[REASON]}
                    yes="Cancel the invitation"
                    done="Invitation cancelled"
                  />
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/team/invitations" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

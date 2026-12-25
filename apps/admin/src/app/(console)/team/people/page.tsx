import { ADMIN_STATUSES } from '@kiosk/shared-types';
import { adminStaff, roleChoices, STAFF_SORTS } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { date, listQuery, search, when, words } from '@/lib/format';
import { Export, Head, Pager, Table, Who } from '@/ui/parts';
import { StaffActions, Status } from '@/ui/team';

export const metadata: Metadata = { title: 'Administrators' };

export default async function People({ searchParams }: PageProps<'/team/people'>) {
  const params = await searchParams;
  const [me, { roles }] = await Promise.all([whoAmI(), load('/team/roles', roleChoices)]);
  const { q, page } = listQuery(params);
  const query = {
    q,
    page,
    role: roles.find((r) => r.role === params.role)?.role ?? '',
    status: ADMIN_STATUSES.find((s) => s === params.status) ?? '',
    sort: STAFF_SORTS.find((s) => s === params.sort) ?? 'name',
    dir: params.dir === 'desc' ? 'desc' : 'asc',
  };
  const d = await load(`/staff${search(query)}`, adminStaff);
  const by = (label: string, key: (typeof STAFF_SORTS)[number]): [string, React.ReactNode] => {
    const on = query.sort === key;
    const dir = on && query.dir === 'asc' ? 'desc' : 'asc';
    return [
      label,
      <Link
        key={key}
        href={`/team/people${search({ ...query, page: '', sort: key, dir })}`}
        className="hover:underline"
        aria-label={`Sort by ${label.toLowerCase()}${on ? `, now ${query.dir === 'asc' ? 'up' : 'down'}` : ''}`}
      >
        {label}
        {on && (query.dir === 'asc' ? ' ↑' : ' ↓')}
      </Link>,
    ];
  };
  return (
    <>
      <Head
        title="Administrators"
        note="A session ends after 8 hours. Everyone signs in with an authenticator."
      >
        {me.sections.includes('reports') && <Export report="administrators" />}
        {me.powers.includes('admins_create') && (
          <Link className="btn btn-navy" href="/team/people/new">
            Add an administrator
          </Link>
        )}
      </Head>
      <form action="/team/people" key={search(query)} className="card mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="q">
            Search
          </label>
          <input
            id="q"
            name="q"
            className="field"
            defaultValue={q}
            maxLength={80}
            placeholder="Name, email or phone"
          />
        </div>
        <div>
          <label className="label" htmlFor="role">
            Role
          </label>
          <select id="role" name="role" className="field" defaultValue={query.role}>
            <option value="">Any</option>
            {roles.map((r) => (
              <option key={r.role} value={r.role}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="status">
            Status
          </label>
          <select id="status" name="status" className="field" defaultValue={query.status}>
            <option value="">All but deleted</option>
            {ADMIN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {words(s)}
              </option>
            ))}
          </select>
        </div>
        <input type="hidden" name="sort" value={query.sort} />
        <input type="hidden" name="dir" value={query.dir} />
        <button className="btn btn-navy">Show</button>
        <Link className="btn" href="/team/people">
          Clear
        </Link>
      </form>
      <Table
        cols={[
          by('Name', 'name'),
          'Phone',
          by('Role', 'role'),
          by('Status', 'status'),
          by('Last sign-in', 'last'),
          by('Created', 'created'),
          'Invited by',
          '',
        ]}
        count={d.rows.length}
        empty="Nobody matches."
      >
        {d.rows.map((p) => (
          <tr key={p.id}>
            <td>
              <Who name={p.name} note={p.email} href={`/team/people/${p.id}`} />
            </td>
            <td className="whitespace-nowrap">{p.phone ? `+${p.phone}` : '–'}</td>
            <td>{p.roleName}</td>
            <td>
              <Status p={p} />
            </td>
            <td className="whitespace-nowrap">
              {p.lastSignIn ? when(p.lastSignIn) : 'Never'}
              {p.signedIn && <span className="block text-xs text-green-dark">Signed in now</span>}
            </td>
            <td className="whitespace-nowrap">{date(p.createdAt)}</td>
            <td>{p.invitedBy ?? '–'}</td>
            <td className="text-right">
              <StaffActions p={p} />
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/team/people" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

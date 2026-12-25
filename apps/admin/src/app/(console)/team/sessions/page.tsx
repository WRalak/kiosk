import { adminSessionList } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { listQuery, search, when } from '@/lib/format';
import { Chip, Filters, Head, Pager, Table, Who } from '@/ui/parts';
import { EndSession } from '@/ui/team';

export const metadata: Metadata = { title: 'Active sessions' };

export default async function Sessions({ searchParams }: PageProps<'/team/sessions'>) {
  const query = listQuery(await searchParams);
  const d = await load(`/sessions${search(query)}`, adminSessionList);
  return (
    <>
      <Head
        title="Active sessions"
        note="Every browser signed in to this console. Each ends by itself after 8 hours."
      />
      <Filters path="/team/sessions" query={query} placeholder="Name or email" views={[]} />
      <Table
        cols={['Who', 'Role', 'Since', 'Last seen', 'Ends', 'Browser', 'Address', '']}
        count={d.rows.length}
        empty="Nobody matches."
      >
        {d.rows.map((s) => (
          <tr key={s.id}>
            <td>
              <Who name={s.person.name} note={s.person.email} href={`/team/people/${s.person.id}`} />
            </td>
            <td>{s.person.role}</td>
            <td className="whitespace-nowrap">{when(s.since)}</td>
            <td className="whitespace-nowrap">{s.seen ? when(s.seen) : '–'}</td>
            <td className="whitespace-nowrap">{when(s.until)}</td>
            <td>{s.device ?? '–'}</td>
            <td>{s.ip ?? '–'}</td>
            <td className="text-right">
              {s.current ? (
                <Chip tone="green">This browser</Chip>
              ) : (
                s.may && <EndSession id={s.id} name={s.person.name} />
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path="/team/sessions" query={query} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

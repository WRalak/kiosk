import { APPLICATION_STATUS_LABELS, APPLICATION_STATUSES, WAITING_APPLICATION } from '@kiosk/shared-types';
import { applicationsResponse } from '@kiosk/validation';
import { load } from '@/lib/api';
import { ago, search, tone, whole } from '@/lib/format';
import { Chip, Filters, Pager, Table, Who } from './parts';

type Query = { q: string; view: string; page: number };
/** Registrations of businesses or riders, with how many stand at each status. */
export async function Applications({
  role,
  path,
  query,
}: {
  role: 'business' | 'rider';
  path: string;
  query: Query;
}) {
  // "All" has no name in an address, and here an address without one means the ones that wait.
  const data = await load(`/applications${search({ ...query, role })}`, applicationsResponse);
  const n = (status: string) => data.counts[status] ?? 0;
  const waiting = WAITING_APPLICATION.reduce((sum, s) => sum + n(s), 0);
  const views: [string, string][] = [
    ['waiting', `To check (${whole(waiting)})`],
    ...APPLICATION_STATUSES.filter((s) => s !== 'draft' && s !== 'submitted').map((s): [string, string] => [
      s,
      `${APPLICATION_STATUS_LABELS[s]} (${whole(n(s))})`,
    ]),
    ['every', 'Every one'],
  ];
  return (
    <>
      <Filters
        path={path}
        query={query}
        placeholder={role === 'business' ? 'Shop, owner, phone or reference' : 'Rider, phone or reference'}
        views={views}
      />
      <Table
        cols={[
          role === 'business' ? 'Business' : 'Rider',
          'About',
          'Reference',
          'Sent',
          'Checked by',
          'Status',
        ]}
        count={data.rows.length}
        empty={query.view === 'waiting' && !query.q ? 'Nobody is waiting.' : 'No applications match.'}
      >
        {data.rows.map((a) => (
          <tr key={a.id}>
            <td>
              <Who
                name={a.title}
                note={role === 'business' ? `${a.applicant} · ${a.phone}` : a.phone}
                href={`${path}/${a.id}`}
              />
            </td>
            <td>
              {a.about}
              {a.kind === 'change' && (
                <p className="mt-1">
                  <Chip tone="navy">New details</Chip>
                </p>
              )}
            </td>
            <td className="whitespace-nowrap tabular-nums">{a.reference}</td>
            <td className="whitespace-nowrap">{a.submittedAt ? `${ago(a.submittedAt)} ago` : '–'}</td>
            <td>{a.reviewer ?? '–'}</td>
            <td>
              <Chip tone={tone(a.status)}>{APPLICATION_STATUS_LABELS[a.status]}</Chip>
              {a.missing > 0 && a.status !== 'approved' && (
                <p className="mt-1 text-xs text-muted">{whole(a.missing)} missing</p>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Pager path={path} query={query} total={data.total} pageSize={data.pageSize} />
    </>
  );
}

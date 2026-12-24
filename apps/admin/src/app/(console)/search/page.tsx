import { searchResponse } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { listQuery, tone, words } from '@/lib/format';
import { Chip, Head, Table } from '@/ui/parts';
import { Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Search' };

export default async function Search({ searchParams }: PageProps<'/search'>) {
  const { q } = listQuery(await searchParams);
  const ask = q.trim();
  const { results } =
    ask.length < 2
      ? { results: [] }
      : await load(`/search?${new URLSearchParams({ q: ask }).toString()}`, searchResponse);
  return (
    <>
      <Head
        title={ask ? `Results for “${ask}”` : 'Find anyone or anything'}
        note="People, businesses, orders and payments your role can open. Press / to search from any page."
      />
      {ask.length < 2 ? (
        <ul className="card list-disc space-y-1 pl-8">
          <li>A name, or part of one</li>
          <li>A phone number, as 07…, 01… or +254…</li>
          <li>An email address</li>
          <li>An order number, such as #1042</li>
          <li>An M-Pesa receipt</li>
          <li>A KIOSK ID, copied from anywhere in this console</li>
        </ul>
      ) : (
        <Table cols={['Kind', 'Record', 'Details', 'Status']} count={results.length} empty="Nothing matches.">
          {results.map((r) => (
            <tr key={r.kind + r.id}>
              <td className="text-muted">{words(r.kind)}</td>
              <td className="font-semibold">
                <Record kind={r.kind} id={r.id}>
                  {r.title}
                </Record>
              </td>
              <td>{r.detail}</td>
              <td>{r.status && <Chip tone={tone(r.status)}>{words(r.status)}</Chip>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

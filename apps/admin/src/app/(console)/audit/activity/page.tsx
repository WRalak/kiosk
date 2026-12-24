import { adminActivity } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { search, when, whole } from '@/lib/format';
import { Head, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Staff activity' };

export default async function Activity() {
  const { staff } = await load('/activity', adminActivity);
  return (
    <>
      <Head title="Staff activity" note="The last 30 days." />
      <Table
        cols={['Who', '#Actions', '#Private details seen', '#Refused', 'Last']}
        count={staff.length}
        empty="Nothing in the last 30 days."
      >
        {staff.map((s) => (
          <tr key={s.email}>
            <td>
              <Link className="link" href={`/audit${search({ actor: s.email })}`}>
                {s.email}
              </Link>
            </td>
            <td className="num">{whole(s.actions)}</td>
            <td className="num">
              <Link className="hover:underline" href={`/audit${search({ actor: s.email, view: 'private' })}`}>
                {whole(s.private)}
              </Link>
            </td>
            <td className="num">
              <Link className="hover:underline" href={`/audit${search({ actor: s.email, view: 'denied' })}`}>
                {whole(s.refused)}
              </Link>
            </td>
            <td className="whitespace-nowrap">{when(s.last)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

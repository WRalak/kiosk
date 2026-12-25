import { adminSegments } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { share, whole } from '@/lib/format';
import { Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Customer segments' };

export default async function Segments() {
  const [d, me] = await Promise.all([load('/segments', adminSegments), whoAmI()]);
  return (
    <>
      <Head title="Customer segments" note="How many people are in each group. Nobody is named here.">
        {me.powers.includes('messages') && (
          <Link className="btn btn-navy" href="/messages/new">
            Write a message
          </Link>
        )}
      </Head>
      <Section
        title="Groups"
        note="Offers reach only those who agreed to them. Someone can be in more than one group."
      >
        <Table cols={['Group', '#People', '#Agreed to offers', '#Share']} count={d.segments.length} empty="">
          {d.segments.map((s) => (
            <tr key={s.key}>
              <td>
                <span className="font-semibold">{s.label}</span>
                <span className="block text-xs text-muted">{s.note}</span>
              </td>
              <td className="num font-semibold">{whole(s.people)}</td>
              <td className="num">{whole(s.agreed)}</td>
              <td className="num">{share(s.agreed, s.people)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="By neighbourhood"
        note="Where customers had orders delivered in the last 90 days. Places with fewer than 5 people are left out."
      >
        <Table
          cols={['Neighbourhood', '#Customers']}
          count={d.estates.length}
          empty="No place has 5 customers yet."
        >
          {d.estates.map((e) => (
            <tr key={e.estate}>
              <td className="font-semibold">{e.estate}</td>
              <td className="num">{whole(e.people)}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

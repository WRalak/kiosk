import { adminCash } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ksh, when } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Chip, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Cash reconciliation' };

export default async function Cash() {
  const [c, me] = await Promise.all([load('/finance/cash', adminCash), whoAmI()]);
  const link = me.sections.includes('riders');
  const agree = c.held === c.books;
  return (
    <>
      <Head title="Cash reconciliation" note="What riders collected at the door and still have to hand in." />
      {!agree && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red-dark">
          {`Riders’ records say ${ksh(c.held)} and the ledger says ${ksh(c.books)}. Find out why before paying riders. It is corrected with a ledger entry, never by changing a balance.`}
        </p>
      )}
      <Tiles
        rows={[
          ['Riders hold now', ksh(c.held)],
          [
            'The ledger says',
            ksh(c.books),
            '/finance/ledger?account=rider_cash',
            agree ? 'They agree' : 'They differ',
          ],
          ['Collected by riders', ksh(c.collected), undefined, 'Last 30 days'],
          ['Handed in', ksh(c.handedIn), undefined, 'Last 30 days'],
        ]}
      />
      <Section title="Who holds it">
        <Table
          cols={['Rider', '#Cash', 'Last handed in', '']}
          count={c.riders.length}
          empty="No rider holds cash."
        >
          {c.riders.map((r) => (
            <tr key={r.id}>
              <td className="font-semibold">
                {link ? (
                  <Link className="hover:underline" href={`/riders/${r.id}`}>
                    {r.name}
                  </Link>
                ) : (
                  r.name
                )}
              </td>
              <td className="num font-semibold">{ksh(r.cash)}</td>
              <td>{r.lastHandedIn ? when(r.lastHandedIn) : 'Never'}</td>
              <td>{r.overLimit && <Chip tone="red">At the limit</Chip>}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Handed in lately">
        <Table
          cols={['When', 'Rider', '#Amount', 'Recorded by', 'Reference']}
          count={c.recent.length}
          empty="Nothing yet."
        >
          {c.recent.map((x, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap">{when(x.at)}</td>
              <td>{x.rider || '–'}</td>
              <td className="num">{ksh(x.amount)}</td>
              <td>{x.by}</td>
              <td>{x.note}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

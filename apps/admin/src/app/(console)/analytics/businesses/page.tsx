import { adminBusinessBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { categoryLabel, ksh, share, whole } from '@/lib/format';
import { LateOrders, Tiles } from '@/ui/boards';
import { Days, daysOf } from '@/ui/now';
import { Head, Section, Table } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Businesses dashboard' };
const Shop = ({ id, name, link }: { id: string; name: string; link: boolean }) =>
  link ? (
    <Link className="font-semibold hover:underline" href={`/businesses/${id}`}>
      {name}
    </Link>
  ) : (
    <span className="font-semibold">{name}</span>
  );

export default async function Businesses({ searchParams }: PageProps<'/analytics/businesses'>) {
  const days = daysOf((await searchParams).days);
  const [me, b] = await Promise.all([whoAmI(), load(`/boards/businesses?days=${days}`, adminBusinessBoard)]);
  const mine = me.sections.includes('businesses');
  return (
    <>
      <Head
        title="Businesses"
        note={
          mine
            ? 'A name opens the shop’s full record, with its orders and money.'
            : 'Totals, and the shops that sell the most.'
        }
      >
        <Updates />
        <Days path="/analytics/businesses" days={days} />
      </Head>
      <Tiles
        rows={[
          ['Registered', whole(b.registered), mine ? '/businesses' : undefined],
          ['Verified', whole(b.verified), mine ? '/businesses?view=active' : undefined],
          ['Online now', whole(b.open), mine ? '/businesses?view=open' : undefined],
          ['Offline now', whole(b.closed), undefined, 'Verified but closed'],
          ['Waiting for approval', whole(b.waiting), mine ? '/businesses?view=pending' : undefined],
          ['Suspended', whole(b.suspended), mine ? '/businesses?view=suspended' : undefined],
          ['Receiving orders today', whole(b.sellingToday)],
          ...(mine
            ? [['With late orders', whole(new Set(b.late.map((x) => x.business)).size)] as [string, string]]
            : []),
        ]}
      />
      {mine && (
        <Section title="Late orders now" note="Past the hour customers are promised.">
          <LateOrders rows={b.late} link={me.sections.includes('orders')} />
        </Section>
      )}
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section title="Top performing" note={`By delivered sales in ${days} days`}>
          <Table
            cols={['Business', 'Category', '#Delivered', '#Sales']}
            count={b.best.length}
            empty="No sales yet."
          >
            {b.best.map((x) => (
              <tr key={x.id}>
                <td>
                  <Shop {...x} link={mine} />
                </td>
                <td>{categoryLabel(x.category)}</td>
                <td className="num">{whole(x.delivered)}</td>
                <td className="num font-semibold">{ksh(x.sales)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        {mine && (
          <div>
            <Section
              title="Orders the shop didn’t take"
              note={`Rejected, cancelled by the shop or left unanswered. Shops with ${b.least} orders or more in ${days} days.`}
            >
              <Table
                cols={['Business', '#Orders', '#Not taken', '#Share']}
                count={b.cancels.length}
                empty="None."
              >
                {b.cancels.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <Shop {...x} link={mine} />
                    </td>
                    <td className="num">{whole(x.orders)}</td>
                    <td className="num">{whole(x.cancelled)}</td>
                    <td className="num font-semibold">{share(x.cancelled, x.orders)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
            <Section
              title="Orders with a complaint"
              note="A refund the customer asked for, or a dispute. Not a verdict."
            >
              <Table
                cols={['Business', '#Orders', '#With a complaint']}
                count={b.complaints.length}
                empty="None."
              >
                {b.complaints.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <Shop {...x} link={mine} />
                    </td>
                    <td className="num">{whole(x.orders)}</td>
                    <td className="num font-semibold">{whole(x.complaints)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          </div>
        )}
      </div>
    </>
  );
}

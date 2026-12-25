import { adminLive, adminRiderBoard } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, mayLoad, whoAmI } from '@/lib/api';
import { count, ksh, minutes, tone, whole, words } from '@/lib/format';
import { LateOrders, Tiles } from '@/ui/boards';
import { Live } from '@/ui/live';
import { Days, daysOf } from '@/ui/now';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { Updates } from '@/ui/updates';

export const metadata: Metadata = { title: 'Riders dashboard' };

export default async function Riders({ searchParams }: PageProps<'/analytics/riders'>) {
  const days = daysOf((await searchParams).days);
  const me = await whoAmI();
  const [b, live] = await Promise.all([
    load(`/boards/riders?days=${days}`, adminRiderBoard),
    me.powers.includes('locate') ? mayLoad('/live', adminLive) : null,
  ]);
  const payouts = me.sections.includes('payouts');
  return (
    <>
      <Head title="Riders" note="A name opens the rider’s full record.">
        {!live && <Updates />}
        <Days path="/analytics/riders" days={days} />
      </Head>
      <Tiles
        rows={[
          ['Registered', whole(b.registered), undefined, 'Everyone who applied'],
          ['Verified', whole(b.verified), '/riders'],
          ['Online', whole(b.online), '/riders?view=working'],
          ['Available', whole(b.available), '/riders?view=online'],
          ['Delivering', whole(b.delivering), '/riders?view=on_delivery'],
          ['Offline', whole(b.offline), '/riders?view=offline'],
          ['With late deliveries', whole(new Set(b.late.map((x) => x.rider)).size)],
          ['Failed deliveries today', whole(b.failedToday), undefined, `${whole(b.failed)} in ${days} days`],
          ['Completed today', whole(b.deliveredToday)],
          ['Earned today', ksh(b.earnedToday), undefined, `${ksh(b.earned)} in ${days} days`],
          ['Owed to riders', ksh(b.owed), undefined, 'Not paid out yet'],
          [
            'Payouts not finished',
            ksh(b.payouts.amount),
            payouts ? '/payouts?view=rider' : undefined,
            count(b.payouts.count, 'payout'),
          ],
        ]}
      />
      {live && (
        <Live live={live} mayReveal={me.powers.includes('reveal')} height={360} ridersOnly lists={false} />
      )}
      <Section title="Performance" note={`Orders placed in the last ${days} days, most delivered first`}>
        <Table
          cols={['Rider', 'Now', '#Delivered', '#Failed', '#Late', '#Usual trip', '#Rating', '#Earned']}
          count={b.riders.length}
          empty="No deliveries in this period."
        >
          {b.riders.map((r) => (
            <tr key={r.id}>
              <td>
                <Link className="font-semibold hover:underline" href={`/riders/${r.id}`}>
                  {r.name}
                </Link>
              </td>
              <td>
                <Chip tone={tone(r.status)}>{r.status === 'online' ? 'Available' : words(r.status)}</Chip>
              </td>
              <td className="num">{whole(r.delivered)}</td>
              <td className="num">{whole(r.failed)}</td>
              <td className="num">{whole(r.late)}</td>
              <td className="num">{minutes(r.minutes)}</td>
              <td className="num">{r.rating?.toFixed(1) ?? '–'}</td>
              <td className="num font-semibold">{ksh(r.earned)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Late deliveries now">
        <LateOrders rows={b.late} link={me.sections.includes('orders')} />
      </Section>
    </>
  );
}

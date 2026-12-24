import { formatPhone } from '@kiosk/utilities';
import { adminCustomer } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { date, ksh, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { OrdersTable } from '@/ui/orders';
import { Head, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Customer' };

export default async function Customer({ params }: PageProps<'/customers/[id]'>) {
  const { id } = await params;
  const c = await load(`/customers/${id}`, adminCustomer);
  return (
    <>
      <Head title={c.name} note={`${formatPhone(c.phone)} · ${c.estate} · joined ${date(c.joinedAt)}`}>
        <Act
          action="customer.credit"
          id={c.id}
          label="Give credit"
          once
          title={`KIOSK credit for ${c.name}`}
          note="An apology KIOSK pays for. It comes off their next order and can’t be withdrawn."
          fields={[
            { name: 'amount', label: 'Amount (KSh)', type: 'number', note: 'Up to KSh 5,000.' },
            { name: 'reason', label: 'Reason', max: 300 },
          ]}
          done="Credit given"
        />
      </Head>
      <Stats>
        <Stat label="Orders" value={whole(c.orders)} />
        <Stat label="Spent" value={ksh(c.spent)} />
        <Stat label="KIOSK credit" value={ksh(c.credit)} />
        <Stat
          label="Points"
          value={whole(c.points)}
          {...(c.flag && { note: c.flag, tone: 'orange' as const })}
        />
      </Stats>
      <Section title="Recent orders">
        <OrdersTable rows={c.recent} empty="No orders yet." />
      </Section>
      <Section title="Credit">
        <Table cols={['When', 'What', '#Change']} count={c.creditMoves.length} empty="No credit yet.">
          {c.creditMoves.map((m, i) => (
            <tr key={i}>
              <td>{when(m.at)}</td>
              <td>{words(m.kind)}</td>
              <td className="num">{m.change > 0 ? `+${ksh(m.change)}` : ksh(m.change)}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

import type { adminOrderRow } from '@kiosk/validation';
import type { z } from 'zod';
import Link from 'next/link';
import { ksh, ORDER, payment, when, words, flagTone } from '@/lib/format';
import { Chip, Table, Who } from './parts';

export function OrdersTable({
  rows,
  empty = 'No orders match.',
}: {
  rows: z.output<typeof adminOrderRow>[];
  empty?: string;
}) {
  return (
    <Table
      cols={['Order', 'Placed', 'Customer', 'Business', 'Rider', '#Total', 'Payment', 'Status']}
      count={rows.length}
      empty={empty}
    >
      {rows.map((o) => {
        const [status, statusTone] = ORDER[o.status];
        const [paid, paidTone] = payment(o.paymentMethod, o.paymentStatus);
        return (
          <tr key={o.id}>
            <td>
              <Link className="font-bold hover:underline" href={`/orders/${o.id}`}>
                #{o.number}
              </Link>
              {o.forOther && (
                <div className="mt-1 text-xs font-semibold text-navy">
                  {o.gift ? 'Gift for someone else' : 'For someone else'}
                </div>
              )}
              {o.flags.map((f) => (
                <div
                  key={f}
                  className={`mt-1 text-xs font-semibold ${flagTone(f) === 'red' ? 'text-red-dark' : 'text-muted'}`}
                >
                  {words(f)}
                </div>
              ))}
            </td>
            <td className="whitespace-nowrap">{when(o.placedAt)}</td>
            <td>
              <Who name={o.customer} note={o.estate} />
            </td>
            <td>{o.business}</td>
            <td>{o.rider}</td>
            <td className="num">{ksh(o.total)}</td>
            <td>
              <Chip tone={paidTone}>{paid}</Chip>
            </td>
            <td>
              <Chip tone={statusTone}>{status}</Chip>
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

'use client';

import type { AdminNow } from '@kiosk/validation';
import Link from 'next/link';
import { ORDER, past } from '@/lib/format';
import { Chip } from './parts';

/** The orders that moved last. Beside a map, choosing one opens it there. */
export function OrderFeed({
  orders,
  onPick,
}: {
  orders: NonNullable<AdminNow['orders']>;
  onPick?: (id: string) => void;
}) {
  return (
    <section aria-label="Live orders" className="card p-0">
      <div className="flex items-center justify-between px-4 py-3">
        <h2>Live orders</h2>
        <Link className="link text-[13px]" href="/live/orders">
          All active
        </Link>
      </div>
      <div
        className="max-h-[590px] overflow-y-auto"
        tabIndex={0}
        role="region"
        aria-label="Orders that moved last"
      >
        <table className="table text-[13px]">
          <thead className="sticky top-0">
            <tr>
              {['Order', 'Business and rider', 'Status'].map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => {
              const [status, tone] = ORDER[o.status];
              return (
                <tr key={o.id}>
                  <td className="font-bold">
                    {onPick ? (
                      <button type="button" className="link" onClick={() => onPick(o.id)}>
                        #{o.number}
                      </button>
                    ) : (
                      <Link className="link" href={`/orders/${o.id}`}>
                        #{o.number}
                      </Link>
                    )}
                  </td>
                  <td>
                    {o.business}
                    <span className="block text-xs text-muted">{o.rider}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    <Chip tone={tone}>{status}</Chip>
                    <span className="mt-0.5 block text-xs text-muted">{past(o.changedAt)}</span>
                  </td>
                </tr>
              );
            })}
            {!orders.length && (
              <tr>
                <td colSpan={3} className="py-10 text-center text-muted">
                  No orders in the last day.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

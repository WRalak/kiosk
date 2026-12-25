'use client';

import type { AdminRiderNow } from '@kiosk/validation';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { orderCard, riderCard } from '@/lib/actions';
import { ago, ksh, minutes, ORDER, past, payment, time, tone, when, words } from '@/lib/format';
import { STAGE } from '@/lib/live-map';
import { Act } from './act';
import { Chip, Facts } from './parts';

export type Pick = { kind: 'rider' | 'order'; id: string };
type OrderNow = NonNullable<Awaited<ReturnType<typeof orderCard>>>;
type Found = { of: string; rider: AdminRiderNow | null; order: OrderNow | null };

/** One rider or order, asked for when its marker is chosen and again whenever the map's data changes. */
export function LiveCard({
  pick,
  version,
  mayReveal,
  onPick,
}: {
  pick: Pick;
  /** Anything that is new each time the page has asked the server. */
  version: unknown;
  mayReveal: boolean;
  onPick: (pick: Pick | null) => void;
}) {
  const key = `${pick.kind}:${pick.id}`;
  const [found, setFound] = useState<Found | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let over = false;
    const { kind, id } = pick;
    void Promise.all([kind === 'rider' ? riderCard(id) : null, kind === 'order' ? orderCard(id) : null]).then(
      ([rider, order]) => !over && setFound({ of: key, rider, order }),
    );
    return () => {
      over = true;
    };
  }, [key, pick, version]);
  useEffect(() => heading.current?.focus(), [key]);
  const now = found?.of === key ? found : null;
  const { rider, order } = now ?? { rider: null, order: null };
  return (
    <section aria-label="Chosen on the map" className="card max-h-[640px] overflow-y-auto">
      <div className="mb-3 flex items-start justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="outline-none">
          {rider?.name ?? (order ? `Order #${order.number}` : now ? 'Not available' : 'Loading…')}
        </h2>
        <button
          type="button"
          onClick={() => onPick(null)}
          aria-label="Close"
          className="rounded-lg p-1 hover:bg-chip"
        >
          <X size={18} />
        </button>
      </div>
      {now && !rider && !order && <p className="text-muted">It’s gone, or your role can’t open it.</p>}
      {rider && <Rider r={rider} mayReveal={mayReveal} onPick={onPick} />}
      {order && <OrderBody o={order} onPick={onPick} />}
    </section>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <h3 className="mt-4 text-[13px]">{title}</h3>
    {children}
  </>
);
const Pickable = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="link" onClick={onClick}>
    {children}
  </button>
);

function Rider({
  r,
  mayReveal,
  onPick,
}: {
  r: AdminRiderNow;
  mayReveal: boolean;
  onPick: (pick: Pick) => void;
}) {
  const c = r.current;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Chip tone={r.suspended ? 'red' : tone(r.status)}>
          {r.suspended ? 'Suspended' : r.status === 'online' ? 'Available' : words(r.status)}
        </Chip>
        {c?.late && <Chip tone="red">Running late</Chip>}
      </div>
      <Facts
        rows={[
          ['Phone', r.phone],
          ['Vehicle', [words(r.vehicle), r.plate].filter(Boolean).join(', ')],
          ['Last position', r.seenAt ? past(r.seenAt) : 'None sent'],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {mayReveal && (
          <Act
            action="reveal"
            label="See phone number"
            fixed={{ kind: 'rider', id: r.id }}
            title={`Why do you need ${r.name}’s details?`}
            note="Each look is recorded with your name and reason."
            fields={[{ name: 'reason', label: 'Reason', type: 'textarea', max: 300 }]}
            yes="Show them"
          />
        )}
        <Link className="btn btn-small" href={`/riders/${r.id}`}>
          Full record
        </Link>
      </div>
      <Part title="Current delivery">
        {c ? (
          <Facts
            rows={[
              [
                'Order',
                <Pickable key="o" onClick={() => onPick({ kind: 'order', id: c.orderId })}>
                  #{c.order}
                </Pickable>,
              ],
              ['Stage', STAGE[c.stage]],
              ['Pickup', c.pickup],
              ['Destination', c.destination],
              ['On it for', c.startedAt ? ago(c.startedAt) : '–'],
              ['Distance left', c.kmLeft === null ? 'No recent position' : `About ${c.kmLeft} km`],
              ['Arrives in', c.etaMinutes === null ? '–' : `About ${c.etaMinutes} min`],
              ['Due', time(c.dueAt)],
              ...(c.more ? [['Stops after this', c.more] as [string, ReactNode]] : []),
            ]}
          />
        ) : (
          <p className="mt-1 text-muted">None.</p>
        )}
      </Part>
      <Part title="Previous delivery">
        {r.previous ? (
          <Facts
            rows={[
              ['Ended', when(r.previous.at)],
              ['Route', `${r.previous.from} → ${r.previous.to}`],
              ['How it ended', words(r.previous.status)],
              ['Pay', ksh(r.previous.earnings)],
            ]}
          />
        ) : (
          <p className="mt-1 text-muted">None yet.</p>
        )}
      </Part>
      <Part title="Earnings">
        <Facts
          rows={[
            ['Today', `${ksh(r.earnedToday)}, ${r.deliveredToday} delivered`],
            ['Last 7 days', ksh(r.earnedWeek)],
          ]}
        />
      </Part>
    </>
  );
}

function OrderBody({ o, onPick }: { o: OrderNow; onPick: (pick: Pick) => void }) {
  const [status, statusTone] = ORDER[o.status];
  const [paid, paidTone] = payment(o.paymentMethod, o.paymentStatus);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Chip tone={statusTone}>{status}</Chip>
        <Chip tone={paidTone}>{paid}</Chip>
        {o.eta?.late && <Chip tone="red">Late</Chip>}
      </div>
      <Facts
        rows={[
          ['Customer', o.customer],
          ['Business', o.business],
          [
            'Rider',
            o.riderId ? (
              <Pickable onClick={() => onPick({ kind: 'rider', id: o.riderId! })}>{o.rider}</Pickable>
            ) : (
              'Not assigned'
            ),
          ],
          ['Delivered to', o.address ?? o.estate],
          ...(o.eta
            ? ([
                ['Due', when(o.eta.dueAt)],
                ['Arrives in', o.eta.minutes === null ? '–' : `About ${minutes(o.eta.minutes)}`],
              ] as [string, ReactNode][])
            : []),
          ['Total', ksh(o.total)],
        ]}
      />
      <Link className="btn btn-small" href={`/orders/${o.id}`}>
        Full record
      </Link>
      <Part title="Products">
        <ul className="mt-1 space-y-1">
          {o.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-3">
              <span>{`${i.qty}× ${i.name}`}</span>
              <span className="tabular-nums">{ksh(i.unitPrice * i.qty)}</span>
            </li>
          ))}
        </ul>
      </Part>
      <Part title="Timeline">
        <ol className="mt-1 space-y-1">
          {o.history.map((h, n) => (
            <li key={n} className="flex justify-between gap-3">
              <span>{h.status === 'pending' ? 'Placed' : ORDER[h.status][0]}</span>
              <time dateTime={h.at} className="text-muted">
                {when(h.at)}
              </time>
            </li>
          ))}
        </ol>
      </Part>
    </>
  );
}

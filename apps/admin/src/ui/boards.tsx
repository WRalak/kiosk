import type { adminBusinessBoard } from '@kiosk/validation';
import Link from 'next/link';
import type { z } from 'zod';
import { ago, ksh, ORDER, share, whole } from '@/lib/format';
import { Chip, Table } from './parts';

/** Figures in a grid: name, value, the list it opens, and what it counts. */
export const Tiles = ({ rows }: { rows: [string, string, string?, string?][] }) => (
  <section aria-label="Figures" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
    {rows.map(([label, value, path, note]) => {
      const inside = (
        <>
          <span className="block text-[13px] text-muted">{label}</span>
          <span className="mt-0.5 block font-head text-xl font-extrabold tabular-nums">{value}</span>
          {note && <span className="block text-xs text-muted">{note}</span>}
        </>
      );
      return path ? (
        <Link key={label} href={path} prefetch={false} className="card block px-4 py-3 hover:border-navy">
          {inside}
        </Link>
      ) : (
        <div key={label} className="card px-4 py-3">
          {inside}
        </div>
      );
    })}
  </section>
);

type Late = z.output<typeof adminBusinessBoard>['late'][number] & { rider?: string };
export const LateOrders = ({ rows, link }: { rows: Late[]; link: boolean }) => (
  <Table
    cols={['Order', 'Business', ...(rows.some((r) => r.rider) ? ['Rider'] : []), 'Status', 'Late by']}
    count={rows.length}
    empty="None. Every open order is within its hour."
  >
    {rows.map((o) => (
      <tr key={o.id}>
        <td className="font-bold">
          {link ? (
            <Link className="link" href={`/orders/${o.id}`}>
              #{o.number}
            </Link>
          ) : (
            `#${o.number}`
          )}
        </td>
        <td>{o.business}</td>
        {o.rider && <td>{o.rider}</td>}
        <td>
          <Chip tone={ORDER[o.status][1]}>{ORDER[o.status][0]}</Chip>
        </td>
        <td className="whitespace-nowrap">{ago(o.dueAt)}</td>
      </tr>
    ))}
  </Table>
);

export const Sales = ({
  first,
  rows,
}: {
  first: string;
  rows: { name: string; orders: number; delivered: number; gmv: number }[];
}) => (
  <Table
    cols={[first, '#Sales', '#Orders', '#Delivered']}
    count={rows.length}
    empty="No orders in this period."
  >
    {rows.map((r) => (
      <tr key={r.name}>
        <td className="font-semibold">{r.name}</td>
        <td className="num font-semibold">{ksh(r.gmv)}</td>
        <td className="num">{whole(r.orders)}</td>
        <td className="num">{share(r.delivered, r.orders)}</td>
      </tr>
    ))}
  </Table>
);

import type { adminDispatch } from '@kiosk/validation';
import Link from 'next/link';
import type { z } from 'zod';
import { ago, count, ksh } from '@/lib/format';
import { Act } from './act';
import { Table } from './parts';
import { REASON } from './record';

type Job = z.output<typeof adminDispatch>['jobs'][number];
/** Waiting jobs, longest first, and a button that gives one to a rider who is free. */
export const DispatchTable = ({ jobs }: { jobs: Job[] }) => (
  <Table
    cols={['Orders', 'From', 'To', 'Waiting', '#Pays', 'Nearest free rider', '']}
    count={jobs.length}
    empty="No job is waiting for a rider."
  >
    {jobs.map((j) => {
      const can = j.riders.filter((r) => !r.cannot);
      const first = can[0];
      return (
        <tr key={j.id}>
          <td className="font-bold">
            {j.orders.map((o) => (
              <Link key={o.id} className="link block" href={`/orders/${o.id}`}>
                #{o.number}
              </Link>
            ))}
          </td>
          <td>
            {j.business}
            <span className="block text-xs text-muted">{j.from}</span>
          </td>
          <td>
            {j.to.join(', ')}
            <span className="block text-xs text-muted">{j.distanceKm} km</span>
          </td>
          <td className="whitespace-nowrap">
            {ago(j.since)}
            {j.declinedBy > 0 && (
              <span className="block text-xs text-muted">{count(j.declinedBy, 'rider')} said no</span>
            )}
          </td>
          <td className="num">
            {ksh(j.pays)}
            {j.cash > 0 && <span className="block text-xs text-muted">{ksh(j.cash)} in cash to collect</span>}
          </td>
          <td>
            {first ? (
              <>
                {first.name}
                <span className="block text-xs text-muted">
                  {`${first.km} km ${first.fresh ? 'away' : 'by estate, no recent position'}`}
                </span>
              </>
            ) : (
              <span className="text-orange-text">{j.riders[0]?.cannot ?? 'Nobody is free'}</span>
            )}
          </td>
          <td className="text-right">
            {can.length > 0 && (
              <Act
                action="job.assign"
                id={j.id}
                label="Give to a rider"
                kind="navy"
                title={`Give ${j.orders.map((o) => `#${o.number}`).join(', ')} to a rider`}
                note="They are told at once, by notification or text. They can still hand the job back."
                fields={[
                  {
                    name: 'riderId',
                    label: 'Rider',
                    type: 'select',
                    options: can.map((r) => [
                      r.id,
                      `${r.name} · ${r.vehicle} · ${r.km} km${r.fresh ? '' : ' by estate'}`,
                    ]),
                  },
                  REASON,
                ]}
                done="The rider has it now"
              />
            )}
          </td>
        </tr>
      );
    })}
  </Table>
);

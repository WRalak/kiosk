import { adminZones } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Head, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Delivery zones' };

export default async function Zones() {
  const { zones, feesUsed, refused } = await load('/zones', adminZones);
  return (
    <>
      <Head title="Delivery zones" note="Estates KIOSK serves, with live rider supply" />
      {refused.length > 0 && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red">
          {`KIOSK is refusing these deliveries because they lose money and no subsidy covers them: ${refused.join('; ')}. A Super Admin can change prices or the subsidy in Settings.`}
        </p>
      )}
      <Table
        cols={['Estate', '#Riders online', '#Orders, last hour', '#Avg. delivery', '#Zone fee', 'Status', '']}
        count={zones.length}
        empty="No zones."
      >
        {zones.map((z) => (
          <tr key={z.id}>
            <td className="font-bold">{z.estate}</td>
            <td className="num">{z.ridersOnline}</td>
            <td className="num">{z.ordersLastHour}</td>
            <td className="num">{z.averageMinutes === null ? '–' : `${z.averageMinutes} min`}</td>
            <td className="num">{feesUsed ? ksh(z.deliveryFee) : '–'}</td>
            <td>
              {!z.active ? (
                <Chip tone="red">Paused</Chip>
              ) : z.ordersLastHour > z.ridersOnline * 3 ? (
                <Chip tone="orange">Low riders</Chip>
              ) : (
                <Chip tone="green">Healthy</Chip>
              )}
            </td>
            <td className="text-right">
              {z.active ? (
                <Act
                  action="zone.set"
                  id={z.id}
                  label="Pause"
                  fixed={{ active: false }}
                  title={`Pause deliveries to ${z.estate}?`}
                  note="Customers there can’t place delivery orders until you resume. Orders already placed go ahead."
                  kind="red"
                  yes="Pause zone"
                />
              ) : (
                <Act action="zone.set" id={z.id} label="Resume" kind="green" fixed={{ active: true }} />
              )}
            </td>
          </tr>
        ))}
      </Table>
      {!feesUsed && (
        <p className="mt-3 text-[13px] text-muted">
          Delivery is priced by distance, so zone fees aren’t used. A Super Admin can change this in Settings
          → Delivery pricing.
        </p>
      )}
    </>
  );
}

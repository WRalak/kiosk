import { adminZones } from '@kiosk/validation';
import { here } from '@kiosk/shared-types';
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
      <Head title="Delivery zones" note="Neighbourhoods KIOSK serves, with live rider supply">
        <Act
          action="zone.add"
          label="Add a neighbourhood"
          kind="navy"
          title="Add a neighbourhood"
          note="Customers, shops and riders can choose it at once. Find the middle of it on a map and copy the two numbers."
          fields={[
            { name: 'estate', label: 'Neighbourhood', max: 60 },
            { name: 'city', label: 'City or town', max: 60, value: zones[0]?.city ?? '' },
            { name: 'region', label: here().regionWord, max: 60, value: zones[0]?.region ?? '' },
            { name: 'lat', label: 'Latitude', type: 'number' },
            { name: 'lng', label: 'Longitude', type: 'number' },
            { name: 'halfKm', label: 'Reaches this far each way (km)', type: 'number', value: 1.3 },
            { name: 'deliveryFee', label: 'Zone fee (KSh)', type: 'number', value: 0 },
          ]}
          done="Neighbourhood added"
        />
      </Head>
      {refused.length > 0 && (
        <p role="alert" className="card mb-5 border-red bg-red-tint font-semibold text-red-dark">
          {`KIOSK is refusing these deliveries because they lose money and no subsidy covers them: ${refused.join('; ')}. A Super Admin can change prices or the subsidy in Settings.`}
        </p>
      )}
      <Table
        cols={[
          'Neighbourhood',
          'City',
          '#Riders online',
          '#Orders, last hour',
          '#Avg. delivery',
          '#Zone fee',
          'Status',
          '',
        ]}
        count={zones.length}
        empty="No zones."
      >
        {zones.map((z) => (
          <tr key={z.id}>
            <td className="font-bold">{z.estate}</td>
            <td>{z.city}</td>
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

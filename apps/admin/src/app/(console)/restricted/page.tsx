import type { RestrictedEventKind } from '@kiosk/shared-types';
import { adminRestricted } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { date, when, whole, words } from '@/lib/format';
import { Chip, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Restricted goods' };

const EVENT: Record<RestrictedEventKind, [string, 'green' | 'red' | 'orange' | 'navy' | 'grey']> = {
  order_placed: ['Order placed', 'navy'],
  order_refused: ['Order refused', 'orange'],
  id_checked: ['ID checked, handed over', 'green'],
  not_handed_over: ['Not handed over', 'red'],
  licence_sent: ['Licence sent', 'navy'],
  licence_approved: ['Licence approved', 'green'],
  licence_rejected: ['Licence turned down', 'red'],
  licence_expired: ['Licence ran out', 'red'],
  licence_withdrawn: ['Licence withdrawn', 'red'],
  shop_stopped: ['Shop paused', 'red'],
  shop_restored: ['Shop open again', 'green'],
};

export default async function Restricted() {
  const [r, me] = await Promise.all([load('/restricted', adminRestricted), whoAmI()]);
  const orders = me.sections.includes('orders');
  const f = r.figures;
  return (
    <>
      <Head
        title="Restricted goods"
        note="Alcohol and anything else with a minimum age: whether it can be sold here, and everything that happened with it."
      >
        <Link className="btn btn-small" href="/licences">
          Licences
        </Link>
        {me.powers.includes('restricted') && (
          <Link className="btn btn-small" href="/settings/prices/restricted">
            Change the rules
          </Link>
        )}
      </Head>
      <div className={`card mb-5 ${r.live ? 'border-green-dark' : 'border-orange'}`} role="status">
        <p className="flex items-center gap-2 font-bold">
          <Chip tone={r.live ? 'green' : 'orange'}>{r.live ? 'On' : 'Off'}</Chip>
          {r.live
            ? 'Licensed shops can sell, under the rules below.'
            : 'Nothing with a minimum age can be sold here.'}
        </p>
        {r.blockers.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {r.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </div>
      <Stats>
        <Stat label="Licensed shops" value={whole(f.licensedShops)} />
        <Stat label="Licences to check" value={whole(f.waitingLicences)} />
        <Stat label="Running out in 30 days" value={whole(f.expiringSoon)} />
        <Stat label="Paused for a licence" value={whole(f.stoppedShops)} />
        <Stat label="Orders on the way" value={whole(f.openOrders)} />
        <Stat label="Not handed over, 30 days" value={whole(f.refusedAtDoor)} />
      </Stats>
      <Section title="Rules in force">
        <div className="card">
          <Facts
            rows={[
              ['Youngest age', `${r.minimumAge}`],
              ['Licences a shop needs', r.licences.join(', ') || 'None named yet'],
              ...(r.places.length
                ? r.places.map(
                    (p) =>
                      [p.region, `${p.hours}${p.except.length ? `. Not in ${p.except.join(', ')}` : ''}`] as [
                        string,
                        string,
                      ],
                  )
                : [['Where', 'Nowhere yet'] as [string, string]]),
              [
                'Law checked by',
                r.legal.checkedBy ? `${r.legal.checkedBy}, ${date(r.legal.checkedOn)}` : 'Nobody yet',
              ],
              ['From', r.legal.source || '–'],
              ['Check again by', r.legal.reviewBy ? date(r.legal.reviewBy) : '–'],
            ]}
          />
        </div>
      </Section>
      <Section title="Orders" note="The last 50.">
        <Table
          cols={['Order', 'Business', 'Where', 'Age', 'Status', 'ID']}
          count={r.orders.length}
          empty="No orders yet."
        >
          {r.orders.map((o) => (
            <tr key={o.id}>
              <td>
                {orders ? (
                  <Link className="link font-bold" href={`/orders/${o.id}`} prefetch={false}>
                    {o.number}
                  </Link>
                ) : (
                  <span className="font-bold">{o.number}</span>
                )}
                <div className="text-xs text-muted">{when(o.placedAt)}</div>
              </td>
              <td>{o.business}</td>
              <td>{o.estate ?? 'Collected'}</td>
              <td>{`${o.idAge}+`}</td>
              <td>{words(o.status)}</td>
              <td>
                <Chip tone={o.idChecked ? 'green' : 'grey'}>{o.idChecked ? 'Checked' : 'Not checked'}</Chip>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="What happened" note="The last 100. Nobody can change or remove these.">
        <Table
          cols={['When', 'What', 'Business', 'Who', 'Detail']}
          count={r.events.length}
          empty="Nothing yet."
        >
          {r.events.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">{when(e.at)}</td>
              <td>
                <Chip tone={EVENT[e.kind][1]}>{EVENT[e.kind][0]}</Chip>
                {e.order && <div className="mt-1 text-xs text-muted">{e.order.number}</div>}
              </td>
              <td>{e.business ?? '–'}</td>
              <td>{e.by}</td>
              <td className="max-w-96">{e.detail || '–'}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

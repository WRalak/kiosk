import { FAIL_REASONS } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { adminOrder } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { flagTone, ksh, ORDER, payment, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Order' };
const LEAVES = { kiosk_rider: 'KIOSK rider', own_staff: 'Business’s own staff', pickup: 'Customer collects' };

export default async function Order({ params }: PageProps<'/orders/[id]'>) {
  const { id } = await params;
  const o = await load(`/orders/${id}`, adminOrder);
  const [status, statusTone] = ORDER[o.status];
  const [paid, paidTone] = payment(o.paymentMethod, o.paymentStatus);
  const failed = FAIL_REASONS.find((r) => r.key === o.failReason)?.label ?? o.failReason;
  return (
    <>
      <Head title={`Order #${o.number}`} note={`Placed ${when(o.placedAt)} · ${o.business}`}>
        {o.proofPhoto && <Act action="order.photo" id={o.id} label="See delivery photo" />}
        {o.canUnassign && (
          <Act
            action="order.unassign"
            id={o.id}
            label="Find another rider"
            title="Take this off the rider?"
            note="Every order on the trip goes back to nearby riders. The rider is told and signed off."
            fields={[{ name: 'reason', label: 'Reason', type: 'textarea', max: 300, note: 'Staff only.' }]}
            done="Offered to other riders"
          />
        )}
        {o.canCancel && (
          <Act
            action="order.cancel"
            id={o.id}
            label="Cancel order"
            kind="red"
            title={`Cancel #${o.number}?`}
            note="The business, rider and customer are told. If the customer paid, a refund is added for approval."
            fields={[
              {
                name: 'reason',
                label: 'Reason',
                type: 'textarea',
                max: 300,
                note: 'The customer sees this.',
              },
            ]}
            done="Order cancelled"
          />
        )}
      </Head>
      <div className="mb-5 flex flex-wrap gap-2">
        <Chip tone={statusTone}>{status}</Chip>
        <Chip tone={paidTone}>{paid}</Chip>
        {o.flags.map((f) => (
          <Chip key={f} tone={flagTone(f)}>
            {words(f)}
          </Chip>
        ))}
      </div>
      {(o.closeReason ?? failed) && (
        <p className="card mb-5">{[failed, o.closeReason].filter(Boolean).join('. ')}</p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div>
          <Section title="Items">
            <Table cols={['Item', '#Each', '#Total']} count={o.items.length} empty="">
              {o.items.map((i, n) => (
                <tr key={n}>
                  <td>{`${i.qty}× ${i.name}`}</td>
                  <td className="num">{ksh(i.unitPrice)}</td>
                  <td className="num">{ksh(i.unitPrice * i.qty)}</td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="Amounts">
            <div className="card">
              <Facts
                rows={[
                  ['Items', ksh(o.subtotal)],
                  ['Discount', ksh(-o.discount)],
                  ['Delivery', ksh(o.deliveryFee)],
                  ['Service fee', ksh(o.serviceFee)],
                  ...(o.credit ? [['KIOSK credit used', ksh(-o.credit)] as [string, string]] : []),
                  ['Customer pays', <strong key="t">{ksh(o.total)}</strong>],
                  [`Commission (${o.commissionPct}%)`, ksh(o.commission)],
                ]}
              />
              <p className="mt-2 text-xs text-muted">
                Rates are the ones in force when the order was placed.
              </p>
            </div>
          </Section>
          {o.economics && (
            <Section title="Delivery, as expected when placed">
              <div className="card">
                <Facts
                  rows={[
                    ['Customer’s delivery fee', ksh(o.economics.fee)],
                    ['Rider pay', ksh(-o.economics.riderPay)],
                    ['Payment processing', ksh(-o.economics.processing)],
                    ['Running cost', ksh(-o.economics.operating)],
                    ['KIOSK makes', <strong key="m">{ksh(o.economics.margin)}</strong>],
                    ...(o.subsidy
                      ? [
                          [
                            o.subsidy.used === null ? 'Subsidy set aside' : 'Subsidy used',
                            ksh(o.subsidy.used ?? o.subsidy.reserved),
                          ] as [string, string],
                        ]
                      : []),
                  ]}
                />
                <p className="mt-2 text-xs text-muted">
                  What the rider really earned is on the trip. Orders that share a trip cost less than this.
                </p>
              </div>
            </Section>
          )}
        </div>
        <div>
          <Section title="People">
            <div className="card">
              <Facts
                rows={[
                  ['Customer', o.customer],
                  ['Phone', o.customerPhone ? formatPhone(o.customerPhone) : 'Hidden'],
                  ['Estate', o.estate],
                  ['Business', o.business],
                  ['Rider', o.rider],
                  ['Leaves by', o.deliveryMode ? LEAVES[o.deliveryMode] : 'Not decided'],
                  ['Distance', o.distanceKm === null ? '–' : `${o.distanceKm} km`],
                ]}
              />
            </div>
          </Section>
          <Section title="Payments">
            <Table
              cols={['Receipt', 'When', '#Amount', 'Status']}
              count={o.payments.length}
              empty="No M-Pesa payment."
            >
              {o.payments.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.receipt ?? '–'}</td>
                  <td>{when(p.at)}</td>
                  <td className="num">{ksh(p.amount)}</td>
                  <td>
                    <Chip tone={tone(p.status)}>{words(p.status)}</Chip>
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="What happened">
            <ol className="card space-y-2">
              {o.history.map((h, n) => (
                <li key={n} className="flex justify-between gap-3">
                  <span className="font-medium">
                    {h.status === 'pending' ? 'Placed' : ORDER[h.status][0]}
                  </span>
                  <time dateTime={h.at} className="text-muted">
                    {when(h.at)}
                  </time>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}

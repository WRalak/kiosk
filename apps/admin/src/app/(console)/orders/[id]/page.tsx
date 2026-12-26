import { FAIL_REASONS, RISK_KINDS } from '@kiosk/shared-types';
import { adminOrder } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { flagTone, ksh, minutes, ORDER, payment, tone, when, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Facts, Head, Section, Table } from '@/ui/parts';
import { Steps } from '@/ui/evidence';
import { RecommendRefund } from '@/ui/tickets';
import { History, OpenCase, REASON, Record, Reveal, TicketLines } from '@/ui/record';

export const metadata: Metadata = { title: 'Order' };
const NOTICE = {
  sent_to_you: 'Someone sent you an order',
  on_the_way: 'On the way, with the PIN',
  delivered: 'Handed over',
  cancelled: 'Not coming',
  withdrawn: 'No longer theirs',
};
const PROVED = { session: 'Signed in', code: 'Code to their own phone', staff: 'Signed-in staff' };
const LEAVES = { kiosk_rider: 'KIOSK rider', own_staff: 'Business’s own staff', pickup: 'Customer collects' };

export default async function Order({ params }: PageProps<'/orders/[id]'>) {
  const { id } = await params;
  const [o, me] = await Promise.all([load(`/orders/${id}`, adminOrder), whoAmI()]);
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  const [status, statusTone] = ORDER[o.status];
  const [paid, paidTone] = payment(o.paymentMethod, o.paymentStatus);
  const failed = FAIL_REASONS.find((r) => r.key === o.failReason)?.label ?? o.failReason;
  return (
    <>
      <Head title={`Order #${o.number}`} note={`Placed ${when(o.placedAt)} · ${o.business} · ID ${o.id}`}>
        <OpenCase me={me} kind="order" id={o.id} name={`#${o.number}`} />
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
        {o.status === 'delivered' && <RecommendRefund orderId={o.id} />}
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
        {o.forOther && <Chip tone="navy">{o.gift ? 'Gift for someone else' : 'For someone else'}</Chip>}
        {o.idAge && <Chip tone="navy">{`ID check, ${o.idAge} or older`}</Chip>}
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
                  <td>
                    {`${i.qty}× ${i.name}`}
                    {i.madeToOrder && <div className="text-xs text-muted">Made for this order</div>}
                  </td>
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
                  [`Discount${o.code ? ` (${o.code})` : ''}`, ksh(-o.discount)],
                  [
                    'Delivery',
                    `${ksh(o.deliveryFee)}${o.surge ? `, ${ksh(o.surge)} of it for busy times` : ''}`,
                  ],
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
                  [
                    o.forOther ? 'Buyer, who pays' : 'Customer',
                    may('customers') ? (
                      <Link key="c" className="link" href={`/customers/${o.customerId}`}>
                        {o.customer}
                      </Link>
                    ) : (
                      o.customer
                    ),
                  ],
                  ['Phone', o.customerPhone ?? 'Hidden'],
                  ['Delivered to', o.address ?? o.estate],
                  [
                    'Business',
                    may('businesses') ? (
                      <Link key="b" className="link" href={`/businesses/${o.businessId}`}>
                        {o.business}
                      </Link>
                    ) : (
                      o.business
                    ),
                  ],
                  [
                    'Rider',
                    o.riderId && may('riders') ? (
                      <Link key="r" className="link" href={`/riders/${o.riderId}`}>
                        {o.rider}
                      </Link>
                    ) : (
                      o.rider
                    ),
                  ],
                  ...(o.eta
                    ? ([
                        ['Due', `${when(o.eta.dueAt)}${o.eta.late ? ', late now' : ''}`],
                        [
                          'Rider arrives in',
                          o.eta.minutes === null ? '–' : `About ${minutes(o.eta.minutes)}`,
                        ],
                      ] as [string, string][])
                    : []),
                  ['Riders who said no', o.declinedBy],
                  ['Leaves by', o.deliveryMode ? LEAVES[o.deliveryMode] : 'Not decided'],
                  ['Distance', o.distanceKm === null ? '–' : `${o.distanceKm} km`],
                ]}
              />
            </div>
          </Section>
          {o.recipient && (
            <Section title="Who receives it">
              <div className="card">
                <Facts
                  rows={[
                    ['Recipient', o.recipient.name],
                    ['Phone', o.recipient.phone],
                    ['Gift', o.recipient.gift ? 'Yes, prices and contents are hidden from them' : 'No'],
                    ['Buyer’s name', o.recipient.showSender ? 'Shown to them' : 'Hidden from them'],
                    ['Message', o.recipient.hasMessage ? 'Yes, private' : 'None'],
                    [
                      'Told by SMS',
                      o.recipient.notices.length ? (
                        <ul key="n">
                          {o.recipient.notices.map((n, i) => (
                            <li key={i}>
                              {`${NOTICE[n.kind]}, ${when(n.at)}${n.sent ? '' : ' (not sent)'}`}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        'Not yet'
                      ),
                    ],
                    ...(o.provedBy
                      ? [
                          [
                            'Proof of delivery',
                            o.provedBy === 'pin' ? 'The recipient’s PIN' : 'A photo at the door',
                          ] as [string, string],
                        ]
                      : []),
                  ]}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Reveal me={me} kind="recipient" id={o.id} name={o.recipient.name} />
                  {o.recipient.canCorrect && (
                    <Act
                      action="order.address"
                      id={o.id}
                      label="Correct the address"
                      title="Correct how to find the door"
                      note="Only within the same neighbourhood, and only after talking to the buyer or the recipient. The buyer and the rider are told. To send it to another person or place, cancel the order."
                      fields={[
                        { name: 'landmark', label: 'Nearby landmark', max: 120 },
                        { name: 'street', label: 'Street or area', max: 120, empty: 'omit' },
                        { name: 'building', label: 'Building', max: 120, empty: 'omit' },
                        { name: 'house', label: 'House or apartment', max: 40, empty: 'omit' },
                        {
                          name: 'directions',
                          label: 'Directions',
                          type: 'textarea',
                          max: 300,
                          empty: 'omit',
                        },
                        REASON,
                      ]}
                      done="Address corrected"
                    />
                  )}
                </div>
                {o.recipient.risks.length > 0 && (
                  <>
                    <h3 className="mt-4 mb-1 font-bold">What stood out</h3>
                    <ul className="space-y-1 text-[13px]">
                      {o.recipient.risks.map((r, i) => (
                        <li key={i}>
                          {`${RISK_KINDS[r.kind].label}, ${when(r.at)}${r.reviewed ? ' (looked at)' : ''}`}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              {o.recipient.changes.length > 0 && (
                <div className="mt-3">
                  <Table
                    cols={['Changed', 'What', 'By', 'How they proved it']}
                    count={o.recipient.changes.length}
                    empty=""
                  >
                    {o.recipient.changes.map((c, i) => (
                      <tr key={i}>
                        <td className="whitespace-nowrap">{when(c.at)}</td>
                        <td>
                          {words(c.changed)}
                          {c.reason && <div className="text-xs text-muted">{c.reason}</div>}
                        </td>
                        <td>{c.by}</td>
                        <td>{PROVED[c.verified]}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
            </Section>
          )}
          {o.shortages.length > 0 && (
            <Section
              title="Not in stock"
              note="What was ordered and what it cost stay as they were. The customer decided about each of these."
            >
              <Table
                cols={['What', 'Offered instead', 'Customer’s answer', '#They pay less']}
                count={o.shortages.length}
                empty=""
              >
                {o.shortages.map((s) => (
                  <tr key={s.id}>
                    <td>{`${s.qty} × ${s.name}`}</td>
                    <td>{s.offer ? `${s.offer.name}, ${ksh(s.offer.price)}` : 'Nothing'}</td>
                    <td>
                      {
                        {
                          asked: 'Not answered yet',
                          left_out: 'Leave it out',
                          swapped: 'Take the other',
                          cancelled: 'Cancel the order',
                          withdrawn: '',
                        }[s.status]
                      }
                    </td>
                    <td className="num">
                      {s.status === 'left_out'
                        ? ksh(s.offLeft)
                        : s.status === 'swapped'
                          ? ksh(s.offSwapped ?? 0)
                          : '–'}
                    </td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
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
          <Section
            title="Every step"
            note="Written by the database as it happened. Nobody can change or remove a line."
          >
            <Steps events={o.record} />
          </Section>
          <Section title="Refunds">
            <Table
              cols={['When', 'Reason', '#Amount', 'Status']}
              count={o.refunds.length}
              empty="No refunds."
            >
              {o.refunds.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{when(r.at)}</td>
                  <td>{r.reason}</td>
                  <td className="num">{ksh(r.amount)}</td>
                  <td>
                    <Chip tone={tone(r.status)}>{words(r.status)}</Chip>
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
          <Section title="Tickets and cases">
            <TicketLines rows={o.tickets} me={me} />
            {o.cases.length > 0 && (
              <ul className="card mt-3 space-y-1">
                {o.cases.map((c) => (
                  <li key={c.id}>
                    <Record kind="case" id={c.id}>
                      {c.number}
                    </Record>{' '}
                    {c.title} · {words(c.status)}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
      <History kind="order" id={o.id} />
    </>
  );
}

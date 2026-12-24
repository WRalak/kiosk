import type { Subject } from '@kiosk/shared-types';
import { formatMoney } from '@kiosk/utilities';
import { sql } from 'drizzle-orm';
import { rows, type DocOf } from '../database/model';
import * as t from '../models';
import { AuditLog } from '../models/admin';
import { Broadcast, BroadcastCopy, Case, Consent, Contact } from '../models/care';
import { CreditMove } from '../models/finance';
import type { Account } from '../models/identity';
import { Order } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';

interface Moment {
  at: string;
  what: string;
  detail: string;
  link: { kind: Subject; id: string } | null;
  by: string;
}
const LATEST = 30;
const MOST = 120;
const plain = (key: string) => key.replaceAll('_', ' ');

/** One customer from the day they joined: how far they got, and everything that happened in one list. */
export async function storyOf(person: DocOf<typeof Account>) {
  const o = t.orders;
  const mine = { customerId: person.id };
  const theirs = (order: typeof t.payments.orderId | typeof t.refunds.orderId) => ({
    $sql: sql`${order} in (select ${o.id} from ${o} where ${o.customerId} = ${person.id})`,
  });
  const [
    [steps],
    orders,
    payments,
    refunds,
    tickets,
    cases,
    copies,
    [sent],
    contacts,
    consents,
    credit,
    staff,
  ] = await Promise.all([
    rows<{
      address: Date | null;
      first: Date | null;
      paid: Date | null;
      got: Date | null;
      second: Date | null;
    }>(sql`
        select
          (select min(${t.addresses.createdAt}) from ${t.addresses} where ${t.addresses.accountId} = ${person.id}) as address,
          (select min(${o.createdAt}) from ${o} where ${o.customerId} = ${person.id}) as first,
          (select min(${t.payments.verifiedAt}) from ${t.payments} join ${o} on ${o.id} = ${t.payments.orderId}
            where ${o.customerId} = ${person.id} and ${t.payments.status} = 'confirmed') as paid,
          (select min(${o.deliveredAt}) from ${o} where ${o.customerId} = ${person.id} and ${o.status} = 'delivered') as got,
          (select ${o.createdAt} from ${o} where ${o.customerId} = ${person.id} order by ${o.createdAt} offset 1 limit 1) as second`),
    Order.find(mine).sort({ createdAt: -1 }).limit(LATEST),
    Payment.find(theirs(t.payments.orderId)).sort({ createdAt: -1 }).limit(LATEST),
    Refund.find(theirs(t.refunds.orderId)).sort({ createdAt: -1 }).limit(LATEST),
    Ticket.find({ accountId: person.id }).sort({ createdAt: -1 }).limit(LATEST),
    Case.find({ subjectKind: 'customer', subjectId: person.id }).sort({ createdAt: -1 }).limit(LATEST),
    BroadcastCopy.find({ accountId: person.id, status: { $in: ['push', 'sms'] } })
      .sort({ createdAt: -1 })
      .limit(LATEST),
    BroadcastCopy.totals<{ n: number; last: Date | null }>(
      { n: sql`count(*)`, last: sql`max(${t.broadcastCopies.createdAt})` },
      { accountId: person.id, status: { $in: ['push', 'sms'] } },
    ),
    Contact.find({ accountId: person.id }).sort({ at: -1 }).limit(LATEST),
    Consent.find({ accountId: person.id }).sort({ at: -1 }).limit(LATEST),
    CreditMove.find({ accountId: person.id }).sort({ createdAt: -1 }).limit(LATEST),
    AuditLog.find({ subjectKind: 'customer', subjectId: person.id, outcome: 'ok' })
      .sort({ at: -1 })
      .limit(LATEST),
  ]);
  const messages = await Broadcast.find({ id: { $in: copies.map((c) => c.broadcastId) } });
  const line = (at: Date, what: string, detail = '', link: Moment['link'] = null, by = ''): Moment => ({
    at: at.toISOString(),
    what,
    detail,
    link,
    by,
  });
  const timeline = [
    line(person.createdAt, 'Joined KIOSK'),
    ...orders.flatMap((x) => {
      const link = { kind: 'order' as const, id: x.id };
      const end = x.history.findLast((h) => ['delivered', 'cancelled', 'rejected'].includes(h.status));
      return [
        line(x.createdAt, `Placed order ${x.number}`, formatMoney(x.total), link),
        ...(end
          ? [
              line(
                end.at,
                `Order ${x.number} ${end.status}`,
                x.failReason ? `Not handed over: ${plain(x.failReason)}` : (x.closeReason ?? ''),
                link,
              ),
            ]
          : []),
      ];
    }),
    ...payments.map((p) =>
      line(p.updatedAt, `Payment ${p.status}`, `${formatMoney(p.amount)} by ${plain(p.method)}`, {
        kind: 'payment',
        id: p.id,
      }),
    ),
    ...refunds.map((r) => line(r.createdAt, `Refund ${r.status}`, `${formatMoney(r.amount)}: ${r.reason}`)),
    ...tickets.flatMap((x) => [
      line(x.createdAt, x.kind === 'dispute' ? 'Opened a dispute' : 'Wrote to support', x.message, {
        kind: 'ticket',
        id: x.id,
      }),
      ...(x.resolvedAt
        ? [line(x.resolvedAt, 'Ticket resolved', x.outcome ?? '', { kind: 'ticket', id: x.id })]
        : []),
    ]),
    ...cases.map((c) =>
      line(c.createdAt, `${c.number} opened`, c.title, { kind: 'case', id: c.id }, c.openedBy),
    ),
    ...copies.map((c) => {
      const message = messages.find((m) => m.id === c.broadcastId);
      return line(
        c.createdAt,
        c.status === 'sms' ? 'Sent an SMS by KIOSK' : 'Sent a notification by KIOSK',
        (message?.texts[person.language] ?? message?.texts.en)?.title ?? '',
        { kind: 'message', id: c.broadcastId },
      );
    }),
    ...contacts.map((c) =>
      line(c.at, `Staff contact by ${plain(c.channel)}: ${plain(c.outcome)}`, c.note, null, c.by),
    ),
    ...consents.map((c) => line(c.at, `Said ${c.given ? 'yes' : 'no'} to offers and news`, plain(c.source))),
    ...credit.map((c) =>
      line(
        c.createdAt,
        `Credit ${c.change > 0 ? 'added' : 'used'}`,
        `${formatMoney(Math.abs(c.change))}, ${plain(c.kind)}`,
      ),
    ),
    // A contact is in the list already, with what was said.
    ...staff
      .filter((a) => a.action !== CONTACTED)
      .map((a) => line(a.at, a.action, a.reason ?? '', null, a.actor)),
  ];
  const iso = (at: Date | null | undefined) => (at ? new Date(at).toISOString() : null);
  return {
    trail: [
      { step: 'Joined', at: person.createdAt.toISOString() },
      { step: 'Saved an address', at: iso(steps?.address) },
      { step: 'Placed a first order', at: iso(steps?.first) },
      { step: 'First M-Pesa payment', at: iso(steps?.paid) },
      { step: 'Got a first delivery', at: iso(steps?.got) },
      { step: 'Placed a second order', at: iso(steps?.second) },
    ],
    timeline: timeline.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MOST),
    messages: { sent: sent?.n ?? 0, last: iso(sent?.last) },
  };
}
/** How a contact is called in the audit log. */
export const CONTACTED = 'Noted a contact';

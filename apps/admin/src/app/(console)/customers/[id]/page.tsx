import {
  COUNTRIES,
  LANGUAGES,
  LIMIT_LABELS,
  LIMITS,
  type CountryCode,
  type Language,
} from '@kiosk/shared-types';
import { adminCustomer } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, date, ksh, ORDER, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Export, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';
import { CaseLines, History, NoteContact, OpenCase, REASON, Record, Reveal, TicketLines } from '@/ui/record';

export const metadata: Metadata = { title: 'Customer' };
const yearAgo = () => new Date(Date.now() - 365 * 86_400_000).toISOString();

export default async function Customer({ params }: PageProps<'/customers/[id]'>) {
  const { id } = await params;
  const [c, me] = await Promise.all([load(`/customers/${id}`, adminCustomer), whoAmI()]);
  const power = (p: (typeof me.powers)[number]) => me.powers.includes(p);
  const may = (s: (typeof me.sections)[number]) => me.sections.includes(s);
  return (
    <>
      <Head title={c.name} note={`Customer · joined ${date(c.joined)} · ID ${c.id}`}>
        {!c.deleted && (
          <>
            <Reveal me={me} kind="customer" id={c.id} name={c.name} />
            <NoteContact kind="customer" id={c.id} name={c.name} />
            <OpenCase me={me} kind="customer" id={c.id} name={c.name} />
            {c.devices.length > 0 && (
              <Act
                action="customer.signout"
                id={c.id}
                label="Sign out everywhere"
                title={`Sign ${c.name} out of every phone?`}
                note="For a lost or shared phone. They sign in again with a code sent to their number."
                fields={[REASON]}
                done="Signed out"
              />
            )}
            {may('privacy') && power('privacy') && (
              <Act
                action="privacy.open"
                label="Privacy request"
                fixed={{ accountId: c.id }}
                title={`A privacy request from ${c.name}`}
                note="Only at their own request. Deletion always needs a second person."
                fields={[
                  {
                    name: 'kind',
                    label: 'What they asked for',
                    type: 'select',
                    options: [
                      ['export', 'A copy of their data'],
                      ['deletion', 'Deletion of their account'],
                    ],
                  },
                  {
                    ...REASON,
                    name: 'received',
                    label: 'How they asked, and how you know it was them',
                  },
                ]}
                done="Request recorded. Find it under Privacy requests."
              />
            )}
            {power('refunds') && (
              <Act
                action="customer.credit"
                id={c.id}
                label="Give credit"
                once
                title={`KIOSK credit for ${c.name}`}
                note="An apology KIOSK pays for. It comes off their next order and can’t be withdrawn."
                fields={[
                  { name: 'amount', label: 'Amount (KSh)', type: 'number' },
                  { name: 'reason', label: 'Reason', max: 300 },
                ]}
                done="Credit given"
              />
            )}
            {power('safety') && (
              <Act
                action="customer.limits"
                id={c.id}
                label={c.limits.length ? 'Change limits' : 'Limit account'}
                kind="red"
                title={`What may ${c.name} not do?`}
                note="They’re told when they try. Untick everything to lift the limits. Orders already placed go ahead."
                fields={[
                  {
                    name: 'limits',
                    label: 'Stop them from',
                    type: 'many',
                    options: LIMITS.map((l) => [l, LIMIT_LABELS[l]]),
                    value: c.limits,
                  },
                  {
                    name: 'until',
                    label: 'Until',
                    type: 'datetime',
                    empty: 'omit',
                    note: 'Leave empty until staff lift it.',
                  },
                  REASON,
                ]}
              />
            )}
          </>
        )}
      </Head>
      {c.deleted && (
        <p className="card mb-5 font-semibold">
          This account was deleted. Only what the law requires is kept.
        </p>
      )}
      {c.limits.length > 0 && (
        <p role="alert" className="card mb-5 border-red bg-red-tint">
          <strong className="text-red-dark">
            {`Stopped from: ${c.limits.map((l) => LIMIT_LABELS[l].toLowerCase()).join(', ')}. `}
          </strong>
          {c.limitsUntil ? `Until ${when(c.limitsUntil)}. ` : 'Until staff lift it. '}
          {c.limitsReason}
        </p>
      )}
      <Stats>
        <Stat label="Orders" value={whole(c.totals.orders)} note={`${whole(c.totals.delivered)} delivered`} />
        <Stat label="Spent" value={ksh(c.totals.spent)} note={`${ksh(c.totals.refunded)} refunded`} />
        <Stat
          label="Cancelled or failed"
          value={whole(c.totals.cancelled + c.totals.failed)}
          note={`${whole(c.totals.failed)} failed deliveries`}
          tone={c.totals.failed > 1 ? 'orange' : 'grey'}
        />
        <Stat label="Credit and points" value={ksh(c.credit)} note={`${whole(c.points)} points`} />
      </Stats>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Profile">
          <div className="card">
            <Facts
              rows={[
                ['Phone', c.phone],
                ['Phone verified', c.verified ? 'Yes, by SMS code' : 'No'],
                ['Email', c.email ?? 'Not given'],
                ['Country', COUNTRIES[c.country as CountryCode]?.name ?? c.country],
                ['Language', LANGUAGES[c.language as Language]?.name ?? c.language],
                ['Last seen', c.lastSeen ? `${ago(c.lastSeen)} ago` : 'Not known'],
                ['Referral code', c.referralCode ?? '–'],
                [
                  'Messages from KIOSK',
                  c.messages.last
                    ? `${whole(c.messages.sent)}, last ${when(c.messages.last)}`
                    : 'None in 180 days',
                ],
                [
                  'Addresses',
                  c.addresses.length
                    ? c.addresses.map((a) => `${a.label} (${a.estate})`).join(', ')
                    : 'None saved',
                ],
                [
                  'Also',
                  c.roles.filter((r) => r.role !== 'customer').length
                    ? c.roles
                        .filter((r) => r.role !== 'customer')
                        .map((r, i) => {
                          const text = `${words(r.role)} (${r.status})`;
                          const to =
                            r.riderId && may('riders')
                              ? `/riders/${r.riderId}`
                              : r.businessId && may('businesses')
                                ? `/businesses/${r.businessId}`
                                : null;
                          return (
                            <span key={i} className="block">
                              {to ? (
                                <Link className="link" href={to}>
                                  {text}
                                </Link>
                              ) : (
                                text
                              )}
                            </span>
                          );
                        })
                    : 'A customer only',
                ],
              ]}
            />
          </div>
        </Section>
        <Section title="How far they got">
          <Table cols={['Step', 'When', '#After']} count={c.trail.length} empty="">
            {c.trail.map((s) => (
              <tr key={s.step} className={s.at ? undefined : 'text-muted'}>
                <td className="font-semibold">{s.step}</td>
                <td className="whitespace-nowrap">{s.at ? when(s.at) : 'Not yet'}</td>
                <td className="num">{s.at && s.at !== c.joined ? ago(c.joined, Date.parse(s.at)) : '–'}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
      <Section
        title="Everything that happened"
        note="Orders, payments, messages, tickets and staff, newest first."
      >
        <div className="max-h-[32rem] overflow-y-auto">
          <Table cols={['When', 'What', 'Details', 'By']} count={c.timeline.length} empty="Nothing yet.">
            {c.timeline.map((e, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{when(e.at)}</td>
                <td>
                  {e.link ? (
                    <Record kind={e.link.kind} id={e.link.id}>
                      {e.what}
                    </Record>
                  ) : (
                    e.what
                  )}
                </td>
                <td className="max-w-md text-muted">
                  <span className="line-clamp-2">{e.detail || '–'}</span>
                </td>
                <td className="text-muted">{e.by || '–'}</td>
              </tr>
            ))}
          </Table>
        </div>
      </Section>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Devices" note="Sign-ins still open.">
          <Table
            cols={['Device', 'App', 'Signed in', 'Last used']}
            count={c.devices.length}
            empty="Not signed in anywhere."
          >
            {c.devices.map((d, i) => (
              <tr key={i}>
                <td>{d.device}</td>
                <td>{d.app ?? 'Not known'}</td>
                <td className="whitespace-nowrap">{date(d.signedIn)}</td>
                <td className="whitespace-nowrap">{ago(d.lastUsed)} ago</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Cases">
          <CaseLines rows={c.cases} />
        </Section>
      </div>
      <Section title="Orders" note="The latest.">
        <Table
          cols={['Order', 'Placed', 'Business', '#Total', 'Status']}
          count={c.orders.length}
          empty="No orders yet."
        >
          {c.orders.map((o) => (
            <tr key={o.id}>
              <td className="font-bold">
                {may('orders') ? (
                  <Link className="link" href={`/orders/${o.id}`}>
                    #{o.number}
                  </Link>
                ) : (
                  `#${o.number}`
                )}
              </td>
              <td className="whitespace-nowrap">{when(o.at)}</td>
              <td>{o.business}</td>
              <td className="num">{ksh(o.total)}</td>
              <td>
                <Chip tone={ORDER[o.status][1]}>{ORDER[o.status][0]}</Chip>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Payments">
          <Table
            cols={['When', 'Receipt', '#Amount', 'Status']}
            count={c.payments.length}
            empty="No payments."
          >
            {c.payments.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap">{when(p.at)}</td>
                <td>
                  {p.receipt ?? '–'}
                  <div className="text-xs text-muted">{`${words(p.method)}${p.order ? ` · #${p.order}` : ''}`}</div>
                </td>
                <td className="num">{ksh(p.amount)}</td>
                <td>
                  <Chip tone={tone(p.status)}>{words(p.status)}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Refunds">
          <Table cols={['When', 'Reason', '#Amount', 'Status']} count={c.refunds.length} empty="No refunds.">
            {c.refunds.map((r) => (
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
        <Section title="Tickets and complaints">
          <TicketLines rows={c.tickets} me={me} />
        </Section>
        <Section title="Promotions and invites">
          <Table
            cols={['What', 'Details']}
            count={c.promotions.length + c.referrals.length}
            empty="No codes used and nobody invited."
          >
            {c.promotions.map((p) => (
              <tr key={p.code}>
                <td className="font-semibold">{p.code}</td>
                <td>{`Used ${p.uses}× · saved ${ksh(p.saved)}`}</td>
              </tr>
            ))}
            {c.referrals.map((r, i) => (
              <tr key={i}>
                <td className="font-semibold">
                  {r.direction === 'invited' ? 'Invited a friend' : 'Was invited'}
                </td>
                <td>{`${words(r.status)} · ${date(r.at)}`}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Credit">
          <Table cols={['When', 'What', '#Change']} count={c.creditMoves.length} empty="No credit yet.">
            {c.creditMoves.map((m, i) => (
              <tr key={i}>
                <td>{when(m.at)}</td>
                <td>{words(m.kind)}</td>
                <td className="num">{m.amount > 0 ? `+${ksh(m.amount)}` : ksh(m.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="What they agreed to">
          <Table cols={['When', 'What', 'Answer', 'Where']} count={c.consents.length} empty="Never asked.">
            {c.consents.map((x, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{when(x.at)}</td>
                <td>{words(x.kind)}</td>
                <td>
                  <Chip tone={x.given ? 'green' : 'grey'}>{x.given ? 'Yes' : 'No'}</Chip>
                </td>
                <td className="text-muted">{words(x.source)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
      <History kind="customer" id={c.id} />
      {may('audit') && (
        <Export
          report="audit"
          label="Export everything staff did here, one year"
          query={`about=${c.id}&from=${encodeURIComponent(yearAgo())}`}
        />
      )}
    </>
  );
}

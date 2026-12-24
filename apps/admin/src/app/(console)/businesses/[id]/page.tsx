import { adminBusiness, adminBusinessRecord, PLANS } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, categoryLabel, date, ksh, ORDER, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Documents } from '@/ui/documents';
import { Rules } from '@/ui/rules';
import { Chip, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';
import {
  CaseLines,
  Contacts,
  History,
  NoteContact,
  OpenCase,
  PayoutLines,
  REASON,
  Reveal,
  TicketLines,
} from '@/ui/record';

export const metadata: Metadata = { title: 'Business' };

export default async function Business({ params }: PageProps<'/businesses/[id]'>) {
  const { id } = await params;
  const [b, more, me] = await Promise.all([
    load(`/businesses/${id}`, adminBusiness),
    load(`/businesses/${id}/record`, adminBusinessRecord),
    whoAmI(),
  ]);
  return (
    <>
      <Head title={b.name} note={`${categoryLabel(b.category)} · ${b.estate} · ID ${b.id}`}>
        <Reveal me={me} kind="business" id={b.id} name={b.name} />
        <NoteContact kind="business" id={b.id} name={b.name} />
        <OpenCase me={me} kind="business" id={b.id} name={b.name} />
        {me.powers.includes('suspend') && (b.status !== 'pending' || b.branchOf) && (
          <Act
            action="business.status"
            id={b.id}
            label={
              b.status === 'active'
                ? 'Suspend'
                : b.status === 'pending'
                  ? 'Approve branch'
                  : 'Let it trade again'
            }
            kind={b.status === 'active' ? 'red' : 'green'}
            fixed={{ status: b.status === 'active' ? 'suspended' : 'active' }}
            title={
              b.status === 'active'
                ? `Suspend ${b.name}?`
                : b.status === 'pending'
                  ? `Approve ${b.name}?`
                  : `Reopen ${b.name}?`
            }
            note={
              b.status === 'active'
                ? 'Customers stop seeing it at once. Orders already accepted go ahead, and money owed stays owed.'
                : b.status === 'pending'
                  ? `A branch of ${b.branchOf}, with the same owner, papers and Till. Check the place is real first.`
                  : undefined
            }
            fields={[REASON]}
          />
        )}
      </Head>
      <Stats>
        <Stat label="Status" value={<Chip tone={tone(b.status)}>{words(b.status)}</Chip>} />
        <Stat
          label="Sales, 30 days"
          value={ksh(more.month.sales)}
          note={`${whole(more.month.orders)} orders · ${ksh(more.month.commission)} commission`}
        />
        <Stat label="Rating" value={b.rating ?? '–'} />
        <Stat
          label="KIOSK owes"
          value={b.owed === null ? 'Finance only' : ksh(b.owed)}
          {...(b.payoutHold && { note: 'Payouts on hold', tone: 'red' as const })}
        />
      </Stats>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="Details">
          <div className="card">
            <Facts
              rows={[
                ['Owner', b.owner],
                ...(b.branchOf ? [['Branch of', b.branchOf] as [string, string]] : []),
                ['Owner’s phone', b.ownerPhone],
                ['Shop phone', b.phone ?? 'Not given'],
                ['Landmark', b.landmark],
                ['Hours', b.hours],
                ['KRA PIN', b.kraPin],
                ['Paid to', b.till],
                ['Plan', words(b.plan)],
                ['Last order', more.lastOrder ? `${ago(more.lastOrder)} ago` : 'None yet'],
                [
                  'Products',
                  `${whole(more.products.available)} on sale, ${whole(more.products.out)} out of stock, ${whole(more.products.hidden)} hidden`,
                ],
                [
                  'Orders, 30 days',
                  `${whole(more.month.delivered)} delivered, ${whole(more.month.declined)} declined, ${whole(more.month.cancelled)} cancelled`,
                ],
                ['Featured', more.featuredUntil ? `Until ${date(more.featuredUntil)}` : 'No'],
              ]}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {me.powers.includes('tills') && (
                <Act
                  action="business.till"
                  id={b.id}
                  label="Change payout number"
                  title={`Where should ${b.name} be paid?`}
                  note="Call the owner on the phone number above first and check the number is registered to them. They get a message about the change."
                  fields={[
                    {
                      name: 'tillKind',
                      label: 'Kind',
                      type: 'select',
                      options: [
                        ['till', 'Till'],
                        ['paybill', 'Paybill'],
                      ],
                    },
                    { name: 'till', label: 'Number', max: 7 },
                    { ...REASON, label: 'How you checked' },
                  ]}
                />
              )}
              {me.powers.includes('prices') && b.status === 'active' && (
                <Act
                  action="business.feature"
                  id={b.id}
                  label={more.featuredUntil ? 'Change featuring' : 'Feature it'}
                  title={`Feature ${b.name}`}
                  note="Featured shops come first under Recommended while they’re open. Prices and stock don’t change."
                  fields={[
                    {
                      name: 'until',
                      label: 'Until',
                      type: 'datetime',
                      empty: 'null',
                      note: 'Leave empty to stop featuring it.',
                    },
                    REASON,
                  ]}
                />
              )}
              {me.powers.includes('prices') && (
                <Act
                  action="business.plan"
                  id={b.id}
                  label="Change plan"
                  title="Change plan"
                  note="Free businesses still get every order."
                  fields={[
                    {
                      name: 'plan',
                      label: 'Plan',
                      type: 'select',
                      options: PLANS.map((p) => [p, words(p)]),
                      value: b.plan,
                    },
                    {
                      name: 'price',
                      label: 'Agreed price a month (KSh)',
                      type: 'number',
                      empty: 'omit',
                      when: { name: 'plan', is: ['enterprise'] },
                    },
                    REASON,
                  ]}
                />
              )}
            </div>
          </div>
        </Section>
        <Section title="Documents" note="Opening one is recorded.">
          <Documents
            kind="business"
            id={b.id}
            list={b.documents}
            editable={me.sections.includes('approvals')}
          />
        </Section>
      </div>
      <Section
        title={`Commission · ${b.commissionPct}% now`}
        note="A rate for this business replaces its category’s rate. Orders keep the rate they were placed with."
        action={
          me.powers.includes('prices') && (
            <Act
              action="commission.add"
              label="Set a rate"
              kind="navy"
              title={`Commission for ${b.name}`}
              fixed={{ businessId: b.id }}
              fields={[
                { name: 'pct', label: 'Commission (%)', type: 'number' },
                {
                  name: 'kind',
                  label: 'Kind',
                  type: 'select',
                  options: [
                    ['standard', 'Standard'],
                    ['promotional', 'Promotional (introductory)'],
                  ],
                },
                {
                  name: 'effectiveFrom',
                  label: 'Starts',
                  type: 'datetime',
                  empty: 'omit',
                  note: 'Leave empty to start now.',
                },
                {
                  name: 'effectiveTo',
                  label: 'Ends',
                  type: 'datetime',
                  when: { name: 'kind', is: ['promotional'] },
                },
                { ...REASON, name: 'note', label: 'Why' },
              ]}
              done="Rate saved"
            />
          )
        }
      >
        <Rules rules={b.rules} empty="No rate of its own. It pays its category’s rate." />
      </Section>
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Latest orders">
          <Table
            cols={['Order', 'Placed', '#Total', 'Status']}
            count={more.orders.length}
            empty="No orders yet."
          >
            {more.orders.map((o) => (
              <tr key={o.id}>
                <td className="font-bold">
                  {me.sections.includes('orders') ? (
                    <Link className="link" href={`/orders/${o.id}`}>
                      #{o.number}
                    </Link>
                  ) : (
                    `#${o.number}`
                  )}
                </td>
                <td className="whitespace-nowrap">{when(o.at)}</td>
                <td className="num">{ksh(o.total)}</td>
                <td>
                  <Chip tone={ORDER[o.status][1]}>{ORDER[o.status][0]}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section
          title="Settlements"
          note={me.sections.includes('payouts') ? undefined : 'Shown to Finance only.'}
        >
          <PayoutLines rows={more.payouts} />
        </Section>
        <Section title="Branches">
          <Table cols={['Branch', 'Estate', 'Status']} count={more.branches.length} empty="One shop only.">
            {more.branches.map((x) => (
              <tr key={x.id}>
                <td>
                  <Link className="link" href={`/businesses/${x.id}`}>
                    {x.name}
                  </Link>
                </td>
                <td>{x.estate}</td>
                <td>
                  <Chip tone={tone(x.status)}>{words(x.status)}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Staff">
          <Table cols={['Name', 'Phone', 'Role', 'Status']} count={more.staff.length} empty="Nobody yet.">
            {more.staff.map((x, i) => (
              <tr key={i}>
                <td className="font-semibold">{x.name}</td>
                <td className="whitespace-nowrap">{x.phone}</td>
                <td>{words(x.role)}</td>
                <td>
                  <Chip tone={x.active ? 'green' : 'grey'}>{x.active ? 'Active' : 'Closed'}</Chip>
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Tickets and complaints">
          <TicketLines rows={more.tickets} me={me} />
        </Section>
        <Section title="Cases">
          <CaseLines rows={more.cases} />
        </Section>
      </div>
      <Contacts kind="business" id={b.id} />
      <History kind="business" id={b.id} />
    </>
  );
}

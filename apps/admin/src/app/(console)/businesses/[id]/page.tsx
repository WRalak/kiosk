import { hasPower } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { adminBusiness, PLANS } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { categoryLabel, ksh, tone, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Documents } from '@/ui/documents';
import { Rules } from '@/ui/rules';
import { Chip, Facts, Head, Section, Stat, Stats } from '@/ui/parts';

export const metadata: Metadata = { title: 'Business' };

export default async function Business({ params }: PageProps<'/businesses/[id]'>) {
  const { id } = await params;
  const [b, me] = await Promise.all([load(`/businesses/${id}`, adminBusiness), whoAmI()]);
  const reason = {
    name: 'reason',
    label: 'Reason',
    type: 'textarea',
    max: 300,
    note: 'Kept in the audit log.',
  } as const;
  return (
    <>
      <Head title={b.name} note={`${categoryLabel(b.category)} · ${b.estate} · ${b.owner}`}>
        {hasPower(me.role, 'suspend') && (b.status !== 'pending' || b.branchOf) && (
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
            fields={[reason]}
          />
        )}
      </Head>
      <Stats>
        <Stat label="Status" value={<Chip tone={tone(b.status)}>{words(b.status)}</Chip>} />
        <Stat label="Orders, 30 days" value={whole(b.orders30)} />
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
                ['Owner’s phone', formatPhone(b.ownerPhone)],
                ['Shop phone', b.phone ? formatPhone(b.phone) : 'Not given'],
                ['Landmark', b.landmark],
                ['Hours', b.hours],
                ['KRA PIN', b.kraPin],
                ['Paid to', b.till],
                ['Plan', words(b.plan)],
              ]}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {hasPower(me.role, 'tills') && (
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
                    { ...reason, label: 'How you checked' },
                  ]}
                />
              )}
              {hasPower(me.role, 'prices') && (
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
          hasPower(me.role, 'prices') && (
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
                { name: 'note', label: 'Note', empty: 'omit', max: 200 },
              ]}
              done="Rate saved"
            />
          )
        }
      >
        <Rules rules={b.rules} empty="No rate of its own. It pays its category’s rate." />
      </Section>
    </>
  );
}

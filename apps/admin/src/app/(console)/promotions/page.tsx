import { adminPromotions } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { date, isoDay, ksh, share, tone, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Export, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Promotions' };

export default async function Promotions() {
  const [d, me] = await Promise.all([load('/promotions', adminPromotions), whoAmI()]);
  const next = new Date();
  next.setUTCDate(next.getUTCDate() + 30);
  return (
    <>
      <Head title="Promotions" note="Codes KIOSK pays for, adverts and referrals">
        {me.sections.includes('reports') && <Export report="promotions" label="Promotion spend" />}
        <Act
          action="promotion.add"
          label="New promotion"
          kind="navy"
          title="New promotion"
          note="KIOSK pays for the discount. The code stops by itself when its budget is spent."
          fields={[
            { name: 'code', label: 'Code', max: 16, note: '3 to 16 letters and numbers' },
            { name: 'name', label: 'What customers see', max: 80 },
            {
              name: 'type',
              label: 'Kind',
              type: 'select',
              options: [
                ['fixed', 'Fixed amount off'],
                ['percent', 'Percentage off'],
                ['free_delivery', 'Free delivery'],
              ],
            },
            {
              name: 'value',
              label: 'Discount (KSh or %)',
              type: 'number',
              when: { name: 'type', is: ['fixed', 'percent'] },
            },
            {
              name: 'maxDiscount',
              label: 'Most it can take off (KSh)',
              type: 'number',
              empty: 'null',
              when: { name: 'type', is: ['percent', 'free_delivery'] },
            },
            { name: 'minSpend', label: 'Smallest order (KSh)', type: 'number', value: 0 },
            { name: 'budget', label: 'Budget (KSh)', type: 'number' },
            { name: 'perCustomer', label: 'Uses per customer', type: 'number', empty: 'null', value: 1 },
            {
              name: 'maxUses',
              label: 'Uses in total',
              type: 'number',
              empty: 'null',
              note: 'Leave empty for no limit but the budget.',
            },
            { name: 'firstOrderOnly', label: 'New customers’ first order only', type: 'checkbox' },
            { name: 'estates', label: 'Estates', type: 'estates', note: 'Tick none for everywhere.' },
            { name: 'startsAt', label: 'Starts', type: 'datetime', value: `${isoDay()}T00:00` },
            { name: 'endsAt', label: 'Ends', type: 'datetime', value: `${isoDay(next)}T23:59` },
          ]}
          done="Promotion started"
        />
      </Head>
      <Section title="Codes">
        <Table
          cols={['Code', 'Offer', 'Who', '#Used', 'Budget', 'Ends', 'Status', '']}
          count={d.promotions.length}
          empty="No codes yet."
        >
          {d.promotions.map((p) => (
            <tr key={p.id}>
              <td className="font-bold">{p.code}</td>
              <td>{p.name}</td>
              <td>{p.who}</td>
              <td className="num">{whole(p.redemptions)}</td>
              <td className="whitespace-nowrap">
                {p.budget === null ? ksh(p.spent) : `${ksh(p.spent)} of ${whole(p.budget)}`}
              </td>
              <td className="whitespace-nowrap">{date(p.endsAt)}</td>
              <td>
                <Chip tone={tone(p.state)}>{words(p.state)}</Chip>
              </td>
              <td className="text-right">
                {(p.state === 'paused' ||
                  p.state === 'running' ||
                  p.state === 'nearly_spent' ||
                  p.state === 'scheduled') && (
                  <Act
                    action="promotion.active"
                    id={p.id}
                    label={p.state === 'paused' ? 'Resume' : 'Pause'}
                    fixed={{ active: p.state === 'paused' }}
                  />
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Adverts"
        note="Adverts are switched on in Settings. Every one is labelled Sponsored in the app. Counts are real views and taps."
      >
        <Table
          cols={['Business', 'Advert', 'Dates', '#Cost', '#Seen', '#Tapped', 'Status', '']}
          count={d.campaigns.length}
          empty="No adverts."
        >
          {d.campaigns.map((c) => (
            <tr key={c.id}>
              <td className="font-bold">{c.business}</td>
              <td>
                {c.title}
                <div className="text-xs text-muted">{words(c.placement)}</div>
              </td>
              <td className="whitespace-nowrap">{`${date(c.startsAt)} – ${date(c.endsAt)}`}</td>
              <td className="num">{ksh(c.budget)}</td>
              <td className="num">{whole(c.impressions)}</td>
              <td className="num">{`${whole(c.clicks)} (${share(c.clicks, c.impressions)})`}</td>
              <td>
                <Chip tone={tone(c.status)}>{words(c.status)}</Chip>
              </td>
              <td>
                <div className="flex gap-2">
                  {c.status === 'review' && (
                    <>
                      <Act
                        action="campaign.act"
                        id={c.id}
                        label="Approve"
                        kind="green"
                        fixed={{ action: 'approve' }}
                        title="Approve this advert?"
                        note={`${ksh(c.budget)} is taken from what KIOSK owes the business.`}
                      />
                      <Act
                        action="campaign.act"
                        id={c.id}
                        label="Refuse"
                        fixed={{ action: 'refuse' }}
                        title="Refuse this advert?"
                        fields={[{ name: 'note', label: 'Why', max: 200 }]}
                      />
                    </>
                  )}
                  {c.status === 'approved' && (
                    <Act
                      action="campaign.act"
                      id={c.id}
                      label="Stop"
                      kind="red"
                      fixed={{ action: 'stop' }}
                      title="Stop this advert?"
                      note="Days it hasn’t run go back to the business."
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section
        title="Referrals"
        note={`${whole(d.referrals.rewarded)} rewarded · ${ksh(d.referrals.spent)} spent · ${whole(d.referrals.waiting)} friends yet to order`}
      >
        <Table
          cols={['Invited by', 'Friend', 'Held because', 'When', '']}
          count={d.referrals.held.length}
          empty="No referrals are being held for checking."
        >
          {d.referrals.held.map((r) => (
            <tr key={r.id}>
              <td className="font-bold">{r.referrer}</td>
              <td>{r.friend}</td>
              <td>{r.reason}</td>
              <td>{date(r.at)}</td>
              <td>
                <div className="flex gap-2">
                  <Act
                    action="referral.decide"
                    id={r.id}
                    label="Pay reward"
                    kind="green"
                    fixed={{ approve: true }}
                    title="Pay this reward?"
                    note="Only if you’re sure these are two different people."
                  />
                  <Act
                    action="referral.decide"
                    id={r.id}
                    label="Refuse"
                    fixed={{ approve: false }}
                    title="Refuse this reward?"
                  />
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

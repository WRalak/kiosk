import { adminGrowth } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { ksh, share, whole } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Campaign analytics' };

export default async function CampaignAnalytics() {
  const g = await load('/growth?weeks=12', adminGrowth);
  const sum = (key: 'uses' | 'cost' | 'sales' | 'newCustomers') =>
    g.promotions.reduce((n, p) => n + p[key], 0);
  return (
    <>
      <Head
        title="Campaign analytics"
        note={`The last ${g.weeks} weeks. Sales with an offer aren’t all because of it: some people would have ordered anyway.`}
      />
      <Tiles
        rows={[
          ['Orders with an offer', whole(sum('uses'))],
          ['Sales with an offer', ksh(sum('sales'))],
          [
            'Cost of offers',
            ksh(sum('cost')),
            undefined,
            `${share(sum('cost'), sum('sales'))} of those sales`,
          ],
          ['New customers', whole(sum('newCustomers')), undefined, 'First order used an offer'],
        ]}
      />
      <Section title="Each promotion">
        <Table
          cols={['Promotion', '#Uses', '#Sales', '#Cost', '#Cost each', '#New customers']}
          count={g.promotions.length}
          empty="No offer has been used."
        >
          {g.promotions.map((p) => (
            <tr key={p.name}>
              <td className="font-semibold">{p.name}</td>
              <td className="num">{whole(p.uses)}</td>
              <td className="num">{ksh(p.sales)}</td>
              <td className="num">{ksh(p.cost)}</td>
              <td className="num">{p.uses ? ksh(Math.round(p.cost / p.uses)) : '–'}</td>
              <td className="num">{whole(p.newCustomers)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Referrals">
        <Table cols={['Step', '#Number', '#Of those invited']} count={3} empty="">
          {(
            [
              ['Friends invited', g.referrals.invited],
              ['Rewards paid', g.referrals.rewarded],
              ['Held for a person to check', g.referrals.held],
            ] as const
          ).map(([name, n]) => (
            <tr key={name}>
              <td className="font-semibold">{name}</td>
              <td className="num">{whole(n)}</td>
              <td className="num">{share(n, g.referrals.invited)}</td>
            </tr>
          ))}
        </Table>
        <p className="mt-2 text-[13px] text-muted">{ksh(g.referrals.spent)} spent on rewards.</p>
      </Section>
    </>
  );
}

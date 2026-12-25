import { adminCustomerBoard, adminGrowth } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { share, whole } from '@/lib/format';
import { Tiles } from '@/ui/boards';
import { Cohorts, pct } from '@/ui/cohorts';
import { Days, daysOf } from '@/ui/now';
import { Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Retention and cohorts' };

export default async function Retention({ searchParams }: PageProps<'/analytics/retention'>) {
  const days = daysOf((await searchParams).days);
  const [b, g] = await Promise.all([
    load(`/boards/customers?days=${days}`, adminCustomerBoard),
    load('/growth?weeks=12', adminGrowth),
  ]);
  return (
    <>
      <Head title="Retention and cohorts" note="Whether people come back. Totals only.">
        <Days path="/analytics/retention" days={days} />
      </Head>
      <Tiles
        rows={[
          [
            'Came back',
            share(b.kept, b.before),
            undefined,
            `${whole(b.kept)} of the ${whole(b.before)} who ordered in the ${days} days before`,
          ],
          [
            'Ordered twice or more',
            share(b.repeat, b.ordering),
            undefined,
            `${whole(b.repeat)} of ${whole(b.ordering)}`,
          ],
          [
            'Businesses still selling',
            pct(g.totals.businessKept),
            undefined,
            `Of ${whole(g.totals.businessKeptOf)} that sold before`,
          ],
        ]}
      />
      <Section title="From joining to a second order" note="Everyone who joined in the last 12 weeks.">
        <Table
          cols={['Step', '#People', '#Of those who joined', '#Days, middle person']}
          count={g.funnel.length}
          empty=""
        >
          {g.funnel.map((s) => (
            <tr key={s.step}>
              <td className="font-semibold">{s.step}</td>
              <td className="num">{whole(s.people)}</td>
              <td className="num">{share(s.people, g.funnel[0]!.people)}</td>
              <td className="num">{s.days ?? '–'}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Cohorts cohorts={g.cohorts} />
    </>
  );
}

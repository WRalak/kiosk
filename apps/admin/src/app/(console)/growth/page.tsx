import { adminGrowth } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { categoryLabel, date, ksh, whole } from '@/lib/format';
import { Compare } from '@/ui/compare';
import { Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Growth' };
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n)}%`);

export default async function Growth({ searchParams }: PageProps<'/growth'>) {
  const asked = Number((await searchParams).weeks);
  const weeks = [8, 12, 26].includes(asked) ? asked : 12;
  const g = await load(`/growth?weeks=${weeks}`, adminGrowth);
  const t = g.totals;
  const lines = (names: string[], pick: (w: (typeof g.byWeek)[number]) => number[]) => ({
    label: 'Week from',
    names,
    data: g.byWeek.map((w) => ({ label: date(w.week), values: pick(w) })),
  });
  const rates: [string, string, string][] = [
    ['Customers activated', pct(t.activated), `of ${whole(t.activatedOf)} who joined`],
    ['Repeat customers', pct(t.repeat), `of ${whole(t.repeatOf)} who ordered`],
    ['Orders each', t.ordersEach === null ? '–' : t.ordersEach.toFixed(1), 'per customer who ordered'],
    ['Businesses activated', pct(t.businessActivated), `of ${whole(t.businessActivatedOf)} approved`],
    ['Businesses still selling', pct(t.businessKept), `of ${whole(t.businessKeptOf)} that sold before`],
    ['Riders active', pct(t.riderActive), `of ${whole(t.riderActiveOf)} approved`],
  ];
  const longest = Math.max(0, ...g.cohorts.map((c) => c.kept.length));
  return (
    <>
      <Head title="Growth" note={`The last ${g.weeks} weeks. Test orders are left out.`}>
        {[8, 12, 26].map((w) => (
          <Link
            key={w}
            href={`/growth?weeks=${w}`}
            aria-current={w === weeks ? 'true' : undefined}
            className="btn btn-small aria-[current]:border-navy aria-[current]:bg-navy-tint"
          >
            {w} weeks
          </Link>
        ))}
      </Head>
      <Section title="Rates" note="Each with the number of people or shops it is a share of.">
        <Table cols={['Measure', '#Now', 'Out of']} count={rates.length} empty="">
          {rates.map(([name, value, of]) => (
            <tr key={name}>
              <td className="font-semibold">{name}</td>
              <td className="num text-base font-extrabold">{value}</td>
              <td className="text-muted">{of}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section
          title="From joining to a second order"
          note={`Everyone who joined in these ${g.weeks} weeks. The days are the middle person’s, from joining.`}
        >
          <Table cols={['Step', '#People', '#Of those who joined', '#Days']} count={g.funnel.length} empty="">
            {g.funnel.map((s) => (
              <tr key={s.step}>
                <td className="font-semibold">{s.step}</td>
                <td className="num">{whole(s.people)}</td>
                <td className="num">
                  {pct(g.funnel[0]!.people ? (s.people / g.funnel[0]!.people) * 100 : null)}
                </td>
                <td className="num">{s.days ?? '–'}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Where they came from" note="KIOSK only knows about invitations.">
          <Table cols={['Source', '#Joined', '#Ordered', '#Ordered again']} count={g.sources.length} empty="">
            {g.sources.map((s) => (
              <tr key={s.source}>
                <td className="font-semibold">{s.source}</td>
                <td className="num">{whole(s.joined)}</td>
                <td className="num">{whole(s.ordered)}</td>
                <td className="num">{whole(s.again)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        {(
          [
            [
              'Customers',
              lines(['New customers', 'Customers who ordered'], (w) => [w.newCustomers, w.buyers]),
              false,
            ],
            ['Orders', lines(['Orders', 'First orders'], (w) => [w.orders, w.firstOrders]), false],
            ['GMV', lines(['GMV'], (w) => [w.gmv]), true],
            ['Average order', lines(['Average order'], (w) => [w.averageOrder]), true],
            [
              'Businesses',
              lines(['New businesses', 'Businesses with orders'], (w) => [
                w.newBusinesses,
                w.sellingBusinesses,
              ]),
              false,
            ],
            [
              'Riders',
              lines(['New riders', 'Riders delivering'], (w) => [w.newRiders, w.workingRiders]),
              false,
            ],
          ] as const
        ).map(([title, chart, money]) => (
          <Section key={title} title={title}>
            <div className="card">
              <Compare {...chart} money={money} />
            </div>
          </Section>
        ))}
      </div>
      <Section
        title="Do they come back?"
        note="People grouped by the week they joined, and the share who ordered that many weeks later."
      >
        <Table
          cols={[
            'Joined in the week from',
            '#People',
            '#Ever ordered',
            ...Array.from({ length: longest }, (_, i) => `#+${i}`),
          ]}
          count={g.cohorts.length}
          empty="Nobody has joined yet."
        >
          {g.cohorts.map((c) => (
            <tr key={c.week}>
              <td className="font-semibold whitespace-nowrap">{date(c.week)}</td>
              <td className="num">{whole(c.size)}</td>
              <td className="num">{c.size ? pct((c.activated / c.size) * 100) : '–'}</td>
              {Array.from({ length: longest }, (_, i) => {
                const n = c.kept[i];
                const share = n === undefined || !c.size ? null : n / c.size;
                return (
                  <td
                    key={i}
                    className="num"
                    title={n === undefined ? undefined : `${n} of ${c.size}`}
                    // One hue, light to dark. The text stays readable on the darkest step.
                    style={
                      share ? { background: `rgb(47 75 171 / ${Math.min(0.45, share * 0.45)})` } : undefined
                    }
                  >
                    {n === undefined ? '' : pct(share === null ? null : share * 100)}
                  </td>
                );
              })}
            </tr>
          ))}
        </Table>
        <p className="mt-2 text-xs text-muted">
          A group of fewer than about 30 people jumps around by chance. Read the number of people first.
        </p>
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section title="Categories">
          <Table
            cols={['Category', '#Orders', '#GMV', '#KIOSK’s share']}
            count={g.categories.length}
            empty="No orders yet."
          >
            {g.categories.map((c) => (
              <tr key={c.category}>
                <td className="font-semibold">{categoryLabel(c.category)}</td>
                <td className="num">{whole(c.orders)}</td>
                <td className="num">{ksh(c.gmv)}</td>
                <td className="num">{ksh(c.revenue)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Neighbourhoods">
          <Table
            cols={['Estate', '#Orders', '#Customers', '#GMV']}
            count={g.places.length}
            empty="No orders yet."
          >
            {g.places.map((x) => (
              <tr key={x.estate}>
                <td className="font-semibold">{x.estate}</td>
                <td className="num">{whole(x.orders)}</td>
                <td className="num">{whole(x.buyers)}</td>
                <td className="num">{ksh(x.gmv)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Promotions">
          <Table
            cols={['Promotion', '#Uses', '#Cost', '#Sales', '#New customers']}
            count={g.promotions.length}
            empty="No codes used."
          >
            {g.promotions.map((x) => (
              <tr key={x.name}>
                <td className="font-semibold">{x.name}</td>
                <td className="num">{whole(x.uses)}</td>
                <td className="num">{ksh(x.cost)}</td>
                <td className="num">{ksh(x.sales)}</td>
                <td className="num">{whole(x.newCustomers)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Referrals">
          <Table cols={['What', '#Number']} count={4} empty="">
            {(
              [
                ['Friends invited', whole(g.referrals.invited)],
                ['Rewards paid', whole(g.referrals.rewarded)],
                ['Held for a person to check', whole(g.referrals.held)],
                ['Spent on rewards', ksh(g.referrals.spent)],
              ] as const
            ).map(([k, v]) => (
              <tr key={k}>
                <td className="font-semibold">{k}</td>
                <td className="num">{v}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
      <Section title="Countries" note="Each in its own money, so they’re never added together.">
        <Table
          cols={['Country', 'Currency', '#Orders', '#GMV', '#Revenue']}
          count={g.countries.length}
          empty="None."
        >
          {g.countries.map((c) => (
            <tr key={c.country}>
              <td className="font-semibold">{c.country}</td>
              <td>{c.currency}</td>
              <td className="num">{whole(c.orders)}</td>
              <td className="num">{whole(c.gmv)}</td>
              <td className="num">{whole(c.revenue)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="What each figure means">
        <dl className="card grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
          {g.definitions.map((d) => (
            <div key={d.name}>
              <dt className="font-semibold">{d.name}</dt>
              <dd className="text-muted">
                {d.meaning}
                <span className="block text-xs">{`Counted this way since ${date(d.since)}`}</span>
              </dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}

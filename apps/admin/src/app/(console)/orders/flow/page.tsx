import { adminFlow } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { minutes, ORDER, share, whole } from '@/lib/format';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Where orders wait' };

export default async function Flow() {
  const [f, me] = await Promise.all([load('/flow', adminFlow), whoAmI()]);
  const seen = { business: me.sections.includes('businesses'), rider: me.sections.includes('riders') };
  const figure = (n: number, unit: 'pct' | 'minutes') => (unit === 'pct' ? `${Math.round(n)}%` : minutes(n));
  return (
    <>
      <Head
        title="Where orders wait"
        note="Orders that aren’t finished, by the step they are at. Orders waiting for payment or for a chosen time aren’t counted."
      />
      <Section title="Now">
        <Table
          cols={['Step', '#Orders', '#Middle wait', '#Longest', '#Stuck after', '#Stuck']}
          count={f.states.length}
          empty=""
        >
          {f.states.map((s) => (
            <tr key={s.status}>
              <td>
                <Chip tone={ORDER[s.status][1]}>{ORDER[s.status][0]}</Chip>
              </td>
              <td className="num">{whole(s.orders)}</td>
              <td className="num">{s.orders ? minutes(s.middle) : '–'}</td>
              <td className="num">{s.orders ? minutes(s.oldest) : '–'}</td>
              <td className="num text-muted">{minutes(s.limit)}</td>
              <td className={`num ${s.stuck ? 'font-bold text-red-dark' : ''}`}>{whole(s.stuck)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="Stuck" note="Longest first. Open one to see its history and what you can do.">
        <Table
          cols={['Order', 'Business', 'Step', '#Waiting']}
          count={f.stuck.length}
          empty="Nothing is stuck."
        >
          {f.stuck.map((o) => (
            <tr key={o.id}>
              <td className="font-bold">
                <Link className="link" href={`/orders/${o.id}`}>
                  #{o.number}
                </Link>
              </td>
              <td>
                {seen.business ? (
                  <Record kind="business" id={o.business.id}>
                    {o.business.name}
                  </Record>
                ) : (
                  o.business.name
                )}
              </td>
              <td>
                <Chip tone={ORDER[o.status][1]}>{ORDER[o.status][0]}</Chip>
              </td>
              <td className="num">{minutes(o.minutes)}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <div className="grid items-start gap-x-5 xl:grid-cols-2">
        <Section
          title="Why orders ended early"
          note={`${whole(f.ended.orders)} in the last ${f.days} days, in the words that were given.`}
        >
          <Table
            cols={['Reason', '#Orders', '#Share']}
            count={f.ended.reasons.length}
            empty="No order ended early."
          >
            {f.ended.reasons.map((r) => (
              <tr key={r.how + r.reason}>
                <td>
                  {r.reason.charAt(0).toUpperCase() + r.reason.slice(1)}
                  <div className="text-xs text-muted">{r.how}</div>
                </td>
                <td className="num">{whole(r.orders)}</td>
                <td className="num">{share(r.orders, f.ended.orders)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section
          title="Far from the middle"
          note={`Shops and riders at twice the middle one or more, in ${f.days} days. Only those with ${f.least} orders or more, and only when there are at least five to compare. Ask before you judge.`}
        >
          <Table
            cols={['Who', 'What', '#Theirs', '#Middle', '#Orders']}
            count={f.outliers.length}
            empty="Nobody stands out."
          >
            {f.outliers.map((x) => (
              <tr key={x.what + x.subject.id}>
                <td>
                  {seen[x.subject.kind as 'business' | 'rider'] ? (
                    <Record kind={x.subject.kind} id={x.subject.id}>
                      {x.subject.name}
                    </Record>
                  ) : (
                    x.subject.name
                  )}
                </td>
                <td>{x.what}</td>
                <td className="num font-semibold">{figure(x.value, x.unit)}</td>
                <td className="num">{figure(x.middle, x.unit)}</td>
                <td className="num">{whole(x.of)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

import type { adminGrowth } from '@kiosk/validation';
import type { z } from 'zod';
import { date, whole } from '@/lib/format';
import { Section, Table } from './parts';

export const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n)}%`);
/** How many of the people who joined in a week ordered in each week after. */
export function Cohorts({ cohorts }: { cohorts: z.output<typeof adminGrowth>['cohorts'] }) {
  const longest = Math.max(0, ...cohorts.map((c) => c.kept.length));
  return (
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
        count={cohorts.length}
        empty="Nobody has joined yet."
      >
        {cohorts.map((c) => (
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
  );
}

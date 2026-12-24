import type { commissionRule } from '@kiosk/validation';
import type { z } from 'zod';
import { date, words } from '@/lib/format';
import { Chip, Table } from './parts';

export function Rules({ rules, empty }: { rules: z.output<typeof commissionRule>[]; empty: string }) {
  return (
    <Table
      cols={['For', '#Rate', 'Kind', 'From', 'To', 'Set by', 'Note', 'State']}
      count={rules.length}
      empty={empty}
    >
      {rules.map((r) => (
        <tr key={r.id}>
          <td className="font-semibold">{r.who}</td>
          <td className="num font-bold">{r.pct}%</td>
          <td>{words(r.kind)}</td>
          <td className="whitespace-nowrap">{date(r.effectiveFrom)}</td>
          <td className="whitespace-nowrap">{r.effectiveTo ? date(r.effectiveTo) : 'No end'}</td>
          <td>{r.by}</td>
          <td>{r.note ?? '–'}</td>
          <td>
            <Chip tone={r.state === 'in_force' ? 'green' : r.state === 'scheduled' ? 'navy' : 'grey'}>
              {words(r.state)}
            </Chip>
          </td>
        </tr>
      ))}
    </Table>
  );
}

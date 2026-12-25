import type { MarginRow } from '@kiosk/utilities';
import { ksh } from '@/lib/format';
import { Chip, Table } from './parts';

/** What one delivery makes at each distance. `refused` lists the rows no subsidy covers. */
export function Margins({ rows, refused }: { rows: MarginRow[]; refused: string[] }) {
  return (
    <Table
      cols={[
        'Delivery',
        '#Customer pays',
        '#Rider earns',
        '#Processing',
        '#Running cost',
        '#KIOSK makes',
        '',
      ]}
      count={rows.length}
      empty="No distances."
    >
      {rows.map((r) => (
        <tr key={r.label}>
          <td className="font-semibold">{r.label}</td>
          <td className="num">{ksh(r.fee)}</td>
          <td className="num">{ksh(r.riderPay)}</td>
          <td className="num">{ksh(r.processing)}</td>
          <td className="num">{ksh(r.operating)}</td>
          <td className={`num font-bold ${r.margin < 0 ? 'text-red-dark' : ''}`}>{ksh(r.margin)}</td>
          <td>
            {r.shortfall === 0 ? (
              <Chip tone="green">Pays for itself</Chip>
            ) : !refused.includes(r.label) ? (
              <Chip tone="orange">{`Subsidised ${ksh(r.shortfall)}`}</Chip>
            ) : (
              <Chip tone="red">Refused</Chip>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

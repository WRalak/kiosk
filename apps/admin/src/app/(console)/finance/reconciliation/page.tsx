import { adminCash, adminFinanceNow, REPORTS, type ReportKey } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ago, ksh, whole } from '@/lib/format';
import { Lines } from '@/ui/now';
import { Chip, Export, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Reconciliation' };
const FILES: ReportKey[] = ['mpesa', 'ledger', 'settlements', 'rider_earnings', 'refunds', 'commission'];

export default async function Reconciliation() {
  const [f, cash, me] = await Promise.all([
    load('/boards/finance', adminFinanceNow),
    load('/finance/cash', adminCash),
    whoAmI(),
  ]);
  const { checks: c } = f;
  const left = (n: number) => <Chip tone={n ? 'orange' : 'green'}>{n ? whole(n) : 'None'}</Chip>;
  const checks: [string, string, React.ReactNode, string | null][] = [
    [
      'Debits equal credits',
      'Every shilling in the ledger has two sides.',
      <Chip key="1" tone={c.balanced ? 'green' : 'red'}>
        {c.balanced ? 'Yes' : 'No'}
      </Chip>,
      '/finance/ledger',
    ],
    [
      'Hourly check of the ledger',
      c.checkedAt ? `Last ran ${ago(c.checkedAt)} ago.` : 'It hasn’t run yet.',
      c.checkedAt ? left(c.ledgerProblems) : <Chip key="2">Not checked yet</Chip>,
      null,
    ],
    [
      'Riders’ cash and the ledger agree',
      `${ksh(cash.held)} against ${ksh(cash.books)}.`,
      <Chip key="3" tone={cash.held === cash.books ? 'green' : 'red'}>
        {cash.held === cash.books ? 'Yes' : 'No'}
      </Chip>,
      '/finance/cash',
    ],
    [
      'Payments without an answer',
      'The provider hasn’t said yes or no.',
      left(c.paymentsWaiting),
      '/transactions?view=pending',
    ],
    [
      'Payments without an order',
      'Money that arrived and fits nothing.',
      left(c.unmatched),
      '/transactions?view=unmatched',
    ],
    [
      'Payouts failed or unconfirmed',
      'Sent, and not confirmed.',
      left(c.payoutsFailed),
      '/payouts?view=attention',
    ],
  ];
  return (
    <>
      <Head
        title="Reconciliation reports"
        note="What KIOSK’s records say. A difference is corrected with a new ledger entry, never by editing an old one."
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Checks">
          <Table cols={['Check', 'Left to settle', '']} count={checks.length} empty="">
            {checks.map(([name, note, state, path]) => (
              <tr key={name}>
                <td>
                  <span className="font-semibold">{name}</span>
                  <span className="block text-xs text-muted">{note}</span>
                </td>
                <td>{state}</td>
                <td className="text-right">
                  {path && (
                    <Link className="link" href={path}>
                      Open
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
        <Lines
          title="What each statement should say"
          note="KIOSK can’t read a statement. Compare each balance by hand."
          rows={
            f.held.length
              ? f.held.map((h) => [h.label, ksh(h.amount), `/finance/ledger?account=${h.key}`])
              : [['Nothing yet', ksh(0)]]
          }
        />
      </div>
      <Section title="Reports to download" note="The last 30 days. Choose another period under Reports.">
        <div className="grid gap-3 md:grid-cols-2">
          {FILES.filter((k) => me.sections.includes(REPORTS[k].section)).map((k) => (
            <article key={k} className="card flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-48 flex-1">
                <h3 className="font-semibold">{REPORTS[k].label}</h3>
                <p className="text-[13px] text-muted">{REPORTS[k].detail}</p>
              </div>
              <Export report={k} label="CSV" />
            </article>
          ))}
        </div>
      </Section>
    </>
  );
}

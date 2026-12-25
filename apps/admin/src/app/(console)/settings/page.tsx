import { adminSettings, CONFIG_LABELS } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { ABOUT } from '@/lib/config';
import { date, ksh, when } from '@/lib/format';
import { Act } from '@/ui/act';
import { Margins } from '@/ui/margins';
import { Chip, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Rates and rules' };
const RULES = [
  'Only a Super Admin can change rates, rules and staff. Changes that move money need a second person.',
  'Nobody can edit a ledger entry, change an old order’s figures or delete an audit entry.',
  'Nobody can act as a customer, business or rider.',
  'Every change is kept with who made it and when it starts. Orders keep the rates they were placed with.',
  'Orders are marked paid only when the payment provider confirms it to our server.',
  'A delivery that loses money is refused unless the promotional subsidy covers it.',
  'Payouts are never sent without a person’s approval.',
  'A session ends after 8 hours. Five wrong attempts lock an account for 15 minutes.',
];

export default async function Settings() {
  const s = await load('/settings', adminSettings);
  return (
    <>
      <Head
        title="Rates and rules"
        note="Every change starts on its date, keeps its history and leaves earlier orders as they were."
      />
      {s.drafts.length > 0 && (
        <Section title="Drafts" note="Nothing changes until one is published.">
          <Table cols={['What', 'Saved by', 'Reason', '']} count={s.drafts.length} empty="">
            {s.drafts.map((d) => (
              <tr key={d.id}>
                <td className="font-semibold">{CONFIG_LABELS[d.key]}</td>
                <td>
                  {d.by}
                  <div className="text-xs text-muted">{when(d.at)}</div>
                </td>
                <td>{d.reason || '–'}</td>
                <td className="text-right">
                  <Link className="btn btn-small" href={`/settings/prices/${d.key}?draft=${d.id}`}>
                    Continue
                  </Link>{' '}
                  <Act
                    action="draft.discard"
                    id={d.id}
                    label="Discard"
                    title="Throw this draft away?"
                    done="Draft discarded"
                  />
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
      <Section title="What is in force">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {s.configs.map((c) => {
            const now = c.history.find((h) => h.state === 'in_force');
            const next = c.history.filter((h) => h.state === 'scheduled').length;
            const on = (c.value as { on?: boolean }).on;
            return (
              <Link
                key={c.key}
                href={`/settings/prices/${c.key}`}
                className="card block hover:border-navy-mid"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-head text-base font-extrabold">{c.label}</span>
                  {on !== undefined && <Chip tone={on ? 'green' : 'grey'}>{on ? 'On' : 'Off'}</Chip>}
                </span>
                <span className="mt-1 block text-[13px] text-muted">{ABOUT[c.key]}</span>
                <span className="mt-2 block text-xs text-muted">
                  {now ? `Set by ${now.by} on ${date(now.effectiveFrom)}` : 'Launch values'}
                  {next > 0 && ` · ${next} scheduled`}
                </span>
              </Link>
            );
          })}
        </div>
      </Section>
      <Section
        title="What each delivery makes"
        note="Customer’s fee less rider pay, processing and running costs, at the prices in force."
        action={
          <Link className="btn btn-small" href="/settings/prices/deliveryMargin">
            Set the margin and subsidy
          </Link>
        }
      >
        {s.margins.refused.length > 0 && (
          <p role="alert" className="card mb-4 border-red bg-red-tint font-semibold text-red-dark">
            {`KIOSK is refusing these deliveries because they lose money and no subsidy covers them: ${s.margins.refused.join('; ')}.`}
          </p>
        )}
        <Margins rows={s.margins.rows} refused={s.margins.refused} />
        <p className="mt-2 text-[13px] text-muted">
          {s.margins.subsidy.on
            ? `Subsidy used this ${s.margins.subsidy.period}: ${ksh(s.margins.subsidy.used)} of ${ksh(s.margins.subsidy.budget)}, at most ${ksh(s.margins.subsidy.maxPerOrder)} an order.`
            : 'The promotional subsidy is off.'}
        </p>
      </Section>
      <Section title="Platform rules">
        <ul className="card list-disc space-y-1.5 pl-9">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Section>
    </>
  );
}

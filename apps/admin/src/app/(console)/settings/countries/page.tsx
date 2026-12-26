import { COUNTRIES, PAYMENT_LABELS, type LaunchCheck } from '@kiosk/shared-types';
import { adminCountries } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { date } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Head, Section, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Countries' };
const CHECKS: Record<LaunchCheck, string> = {
  payments: 'A real payment, refund and payout went through with every provider that is switched on',
  legal: 'Licences, data protection and terms are in place for this country',
  tax: 'Tax registration and receipts are agreed with an accountant there',
  operations: 'Zones, prices, riders, support hours and emergency numbers are ready',
  languages: 'A native speaker has checked every word about money, the law and safety',
};

export default async function Countries() {
  const [{ countries }, me] = await Promise.all([load('/countries', adminCountries), whoAmI()]);
  const now = countries.find((c) => c.code === me.country)!;
  return (
    <>
      <Head
        title="Countries"
        note="A country opens only when every check below has a name beside it and a payment provider works."
      >
        <Link className="btn btn-small" href="/settings">
          Back to settings
        </Link>
      </Head>
      <Table
        cols={['Country', 'Currency', 'Ways to pay', 'Status', 'Still needed']}
        count={countries.length}
        empty=""
      >
        {countries.map((c) => (
          <tr key={c.code}>
            <td className="font-bold">{c.name}</td>
            <td>{c.currency}</td>
            <td>
              <span className="flex flex-wrap gap-1.5">
                {c.methods.map((m) => (
                  <Chip key={m.method} tone={m.on && m.ready ? 'green' : m.on ? 'orange' : 'grey'}>
                    {`${PAYMENT_LABELS[m.method]}: ${m.on ? (m.ready ? 'on' : 'on, no keys') : m.ready ? 'off' : 'not set up'}`}
                  </Chip>
                ))}
              </span>
            </td>
            <td>
              <Chip tone={c.open ? 'green' : 'grey'}>{c.home ? 'Home' : c.open ? 'Open' : 'Closed'}</Chip>
            </td>
            <td className="text-[13px]">{c.needed.length ? c.needed.join('; ') : 'Nothing'}</td>
          </tr>
        ))}
      </Table>
      <Section
        title={`${now.name}: checks before opening`}
        note="Sign only what you have checked yourself. Your name, the time and your note are kept for good."
      >
        <ul className="card mb-4 list-disc space-y-1 pl-9">
          {now.legal.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <Table cols={['Check', 'Signed', '']} count={now.checks.length} empty="">
          {now.checks.map(({ check, signed }) => (
            <tr key={check}>
              <td>{CHECKS[check]}</td>
              <td>
                {signed ? (
                  `${signed.by}, ${date(signed.at)}. ${signed.note}`
                ) : (
                  <Chip tone="yellow">Not yet</Chip>
                )}
              </td>
              <td className="text-right">
                <Act
                  action="country.check"
                  label={signed ? 'Sign again' : 'Sign'}
                  fixed={{ check }}
                  title={`Sign for ${now.name}`}
                  note={CHECKS[check]}
                  fields={[
                    {
                      name: 'note',
                      label: 'What you checked, and where the proof is kept',
                      type: 'textarea',
                      max: 500,
                    },
                  ]}
                  done="Signed"
                />
              </td>
            </tr>
          ))}
        </Table>
        {!now.home && (
          <div className="mt-4">
            <Act
              action="country.open"
              label={now.open ? `Close ${now.name}` : `Open ${now.name}`}
              kind={now.open ? 'red' : 'green'}
              why={!now.open && now.needed.length > 0 && `Still needed: ${now.needed.join(', ')}`}
              fixed={{ open: !now.open }}
              title={now.open ? `Close ${now.name}?` : `Open ${now.name} to customers?`}
              note={
                now.open
                  ? 'Nobody there can use the apps until it opens again. Finish open orders first.'
                  : `People with ${COUNTRIES[now.code].phone.prefix} numbers can join and order straight away.`
              }
            />
          </div>
        )}
        {me.countries.length > 1 && (
          <p className="mt-3 text-[13px] text-muted">
            To work on another country, choose it at the bottom of the menu. Prices, zones, providers and
            languages are separate for each.
          </p>
        )}
      </Section>
    </>
  );
}

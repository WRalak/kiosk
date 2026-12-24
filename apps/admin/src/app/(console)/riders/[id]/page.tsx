import { hasPower } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { adminRider } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { ksh, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Documents } from '@/ui/documents';
import { Chip, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';

export const metadata: Metadata = { title: 'Rider' };

export default async function Rider({ params }: PageProps<'/riders/[id]'>) {
  const { id } = await params;
  const [r, me] = await Promise.all([load(`/riders/${id}`, adminRider), whoAmI()]);
  return (
    <>
      <Head title={r.name} note={[words(r.vehicle), r.plate, r.estate].filter(Boolean).join(' · ')}>
        {hasPower(me.role, 'cash') && r.cashInHand > 0 && (
          <Act
            action="rider.cash"
            id={r.id}
            label="Count in cash"
            kind="green"
            once
            title={`Cash from ${r.name}`}
            note={`They hold ${ksh(r.cashInHand)}. Count the cash in front of them before you record it.`}
            fields={[
              { name: 'amount', label: 'Amount (KSh)', type: 'number' },
              { name: 'note', label: 'Note', empty: 'omit' },
            ]}
            done="Cash recorded"
          />
        )}
        {hasPower(me.role, 'suspend') && (
          <Act
            action="rider.suspend"
            id={r.id}
            label={r.suspended ? 'Let them ride again' : 'Suspend'}
            kind={r.suspended ? 'green' : 'red'}
            fixed={{ suspended: !r.suspended }}
            title={r.suspended ? `Reinstate ${r.name}?` : `Suspend ${r.name}?`}
            note={
              r.suspended ? undefined : 'They get no new jobs. A delivery in progress can still be finished.'
            }
            fields={[{ name: 'reason', label: 'Reason', type: 'textarea', max: 300 }]}
          />
        )}
      </Head>
      <Stats>
        <Stat
          label="Status"
          value={
            <Chip tone={r.suspended ? 'red' : tone(r.status)}>
              {r.suspended ? 'Suspended' : words(r.status)}
            </Chip>
          }
        />
        <Stat label="Cash held" value={ksh(r.cashInHand)} />
        <Stat label="Earned today" value={ksh(r.earnedToday)} />
        <Stat
          label="KIOSK owes"
          value={r.owed === null ? 'Finance only' : ksh(r.owed)}
          {...(r.payoutHold && { note: 'Payouts on hold', tone: 'red' as const })}
        />
      </Stats>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="Details">
          <div className="card">
            <Facts
              rows={[
                ['Phone', formatPhone(r.phone)],
                ['Deliveries', whole(r.drops)],
                ['On time', r.onTimePct === null ? '–' : `${r.onTimePct}%`],
                ['Rating', r.rating ?? '–'],
              ]}
            />
          </div>
        </Section>
        <Section title="Documents" note="Opening one is recorded.">
          <Documents kind="rider" id={r.id} list={r.documentList} editable />
        </Section>
      </div>
      <Section title="Recent jobs">
        <Table cols={['When', '#Drops', '#Pay', 'Status']} count={r.recent.length} empty="No jobs yet.">
          {r.recent.map((j) => (
            <tr key={j.id}>
              <td>{when(j.at)}</td>
              <td className="num">{j.drops}</td>
              <td className="num">{ksh(j.earnings)}</td>
              <td>
                <Chip>{words(j.status)}</Chip>
              </td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

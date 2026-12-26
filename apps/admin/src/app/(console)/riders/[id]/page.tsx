import { adminRider, adminRiderRecord } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { ksh, tone, when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Documents } from '@/ui/documents';
import { Chip, Facts, Head, Section, Stat, Stats, Table } from '@/ui/parts';
import {
  CaseLines,
  Contacts,
  History,
  NoteContact,
  OpenCase,
  PayoutLines,
  REASON,
  Record,
  Reveal,
  TicketLines,
} from '@/ui/record';

export const metadata: Metadata = { title: 'Rider' };

export default async function Rider({ params }: PageProps<'/riders/[id]'>) {
  const { id } = await params;
  const [r, more, me] = await Promise.all([
    load(`/riders/${id}`, adminRider),
    load(`/riders/${id}/record`, adminRiderRecord),
    whoAmI(),
  ]);
  return (
    <>
      <Head
        title={r.name}
        note={[words(r.vehicle), r.plate, r.estate, `ID ${r.id}`].filter(Boolean).join(' · ')}
      >
        <Link className="btn btn-small" href={`/riders/applications?view=every&q=${r.id}`}>
          Application
        </Link>
        <Reveal me={me} kind="rider" id={r.id} name={r.name} />
        <NoteContact kind="rider" id={r.id} name={r.name} />
        <OpenCase me={me} kind="rider" id={r.id} name={r.name} />
        {me.powers.includes('cash') && r.cashInHand > 0 && (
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
        {me.powers.includes('suspend') && (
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
            fields={[REASON]}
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
                ['Phone', r.phone],
                ['Emergency contact', more.hasEmergencyContact ? 'Given' : 'Not given'],
                ['Deliveries', whole(r.drops)],
                ['On time', r.onTimePct === null ? '–' : `${r.onTimePct}%`],
                ['Rating', r.rating ?? '–'],
                [
                  'Last 30 days',
                  `${whole(more.month.delivered)} delivered, ${whole(more.month.failed)} failed, ${whole(more.month.trips)} trips`,
                ],
                ['Earned, 30 days', ksh(more.month.earned)],
                ['Online, 30 days', `${more.month.hoursOnline.toFixed(1)} h`],
              ]}
            />
          </div>
        </Section>
        <Section title="Documents" note="Opening one is recorded.">
          <Documents kind="rider" id={r.id} list={r.documentList} editable />
        </Section>
      </div>
      <Section title="Recent trips">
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
      <div className="grid items-start gap-x-5 lg:grid-cols-2">
        <Section title="Failed deliveries">
          <Table cols={['When', 'Order', 'Why']} count={more.failures.length} empty="None.">
            {more.failures.map((f) => (
              <tr key={f.orderId}>
                <td className="whitespace-nowrap">{when(f.at)}</td>
                <td>
                  <Record kind="order" id={f.orderId}>
                    #{f.number}
                  </Record>
                </td>
                <td>{f.why}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Online and offline" note="Newest first, kept for 180 days.">
          <div className="max-h-80 overflow-y-auto">
            <Table cols={['When', 'Status']} count={more.shifts.length} empty="Not online yet.">
              {more.shifts.map((x, i) => (
                <tr key={i}>
                  <td className="whitespace-nowrap">{when(x.at)}</td>
                  <td>
                    <Chip tone={tone(x.status)}>{words(x.status)}</Chip>
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        </Section>
        <Section
          title="Payouts"
          note={me.sections.includes('payouts') ? undefined : 'Shown to Finance only.'}
        >
          <PayoutLines rows={more.payouts} />
        </Section>
        <Section title="Cash">
          <Table cols={['When', 'What', '#Amount']} count={more.cash.length} empty="No cash yet.">
            {more.cash.map((x, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{when(x.at)}</td>
                <td>{x.what}</td>
                <td className="num">{ksh(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Tickets and complaints">
          <TicketLines rows={more.tickets} me={me} />
        </Section>
        <Section title="Cases">
          <CaseLines rows={more.cases} />
        </Section>
      </div>
      <Contacts kind="rider" id={r.id} />
      <History kind="rider" id={r.id} />
    </>
  );
}

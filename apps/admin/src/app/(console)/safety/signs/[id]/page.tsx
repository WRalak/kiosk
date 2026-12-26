import { RISK_OUTCOMES } from '@kiosk/shared-types';
import { adminAssessment } from '@kiosk/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load, whoAmI } from '@/lib/api';
import { when, whole, words } from '@/lib/format';
import { Act } from '@/ui/act';
import { Chip, Head, Section, Table } from '@/ui/parts';
import { REASON, Record } from '@/ui/record';
import { Score } from '@/ui/score';

export const metadata: Metadata = { title: 'Warning signs' };

export default async function Sign({ params }: PageProps<'/safety/signs/[id]'>) {
  const { id } = await params;
  const [a, me] = await Promise.all([load(`/assessments/${id}`, adminAssessment), whoAmI()]);
  const { kind } = a.subject;
  // Whoever looks into a colleague does it with the person who manages staff, not in a customer case.
  const outcomes = Object.entries(RISK_OUTCOMES).filter(([k]) => kind !== 'staff' || k !== 'case_opened');
  return (
    <>
      <Head
        title={a.subject.name}
        note={`${words(kind)} · noticed ${when(a.at)}${a.seenAt === a.at ? '' : ` · last counted ${when(a.seenAt)}`}`}
      >
        {kind !== 'staff' && (
          <Record kind={kind} id={a.subject.id}>
            Open their page
          </Record>
        )}
        {!a.outcome && me.powers.includes('safety') && (
          <Act
            action="assessment.review"
            id={a.id}
            label="Write what you found"
            kind="navy"
            title="What did you find?"
            note="This changes nothing for them. It comes back only if there is a new sign, or clearly more of the same."
            fields={[
              { name: 'outcome', label: 'What it was', type: 'select', options: outcomes },
              { ...REASON, label: 'What you looked at, and what you found' },
            ]}
            done="Written down"
          />
        )}
      </Head>
      <div className="mb-5">
        <Score of={a} />
      </div>
      {a.outcome && (
        <p className="card mb-5">
          <strong>{`${RISK_OUTCOMES[a.outcome]}. `}</strong>
          {`${a.note} (${a.reviewedBy}, ${when(a.reviewedAt!)}) `}
          {a.caseId && (
            <Link className="link" href={`/safety/${a.caseId}`}>
              See the case
            </Link>
          )}
        </p>
      )}
      <Section
        title="Why this score"
        note="Each sign adds points. One kind of sign alone can’t reach “High”, however often it happened."
      >
        <Table
          cols={['Sign', 'What was counted', 'Could also be', '#Points']}
          count={a.signs.length}
          empty="No signs."
        >
          {a.signs.map((s) => (
            <tr key={s.rule} className="align-top">
              <td className="font-semibold">{s.label}</td>
              <td>
                {`${whole(s.count)} ${s.counts} in ${s.days === 1 ? 'a day' : `${s.days} days`}`}
                <div className="text-xs text-muted">{`Noticed from ${s.from}`}</div>
              </td>
              <td className="max-w-80 text-muted">{s.innocent}</td>
              <td className="num">{s.points}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <Section title="What was found before">
        <Table
          cols={['When', '#Score', 'Outcome', 'What was found', 'By']}
          count={a.earlier.length}
          empty="This is the first time."
        >
          {a.earlier.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">{when(e.at)}</td>
              <td className="num">{e.score}</td>
              <td>
                <Chip>{words(e.outcome)}</Chip>
              </td>
              <td>{e.note}</td>
              <td>{e.by}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

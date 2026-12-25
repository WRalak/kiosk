import { SUBJECTS, type Subject } from '@kiosk/shared-types';
import { adminAudit } from '@kiosk/validation';
import type { Metadata } from 'next';
import { load, whoAmI } from '@/lib/api';
import { changes } from '@/lib/config';
import { fromDay, listQuery, roleLabel, search, tone, when, words } from '@/lib/format';
import { Chip, Export, Head, Pager, Table } from '@/ui/parts';
import { options, Record } from '@/ui/record';

export const metadata: Metadata = { title: 'Audit logs' };
const VIEWS = [
  ['all', 'Everything'],
  ['ok', 'Done'],
  ['denied', 'Denied'],
  ['failed', 'Failed'],
  ['private', 'Private details seen'],
  ['approved', 'Agreed by two people'],
];

export default async function Audit({ searchParams }: PageProps<'/audit'>) {
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === 'string' ? params[k].trim().slice(0, 254) : '');
  const { q, view, page } = listQuery(params);
  const kind = SUBJECTS.find((s) => s === one('kind')) ?? '';
  const shown = {
    q,
    view,
    page,
    kind,
    id: one('id').slice(0, 60),
    actor: one('actor'),
    from: one('from'),
    to: one('to'),
  };
  const me = await whoAmI();
  const d = await load(
    `/audit${search({ ...shown, from: fromDay(shown.from), to: fromDay(shown.to, 1) })}`,
    adminAudit,
  );
  return (
    <>
      <Head
        title="Audit logs"
        note="Every staff action, kept for good. Nobody can change or delete an entry."
      >
        {me.sections.includes('reports') && (
          <Export
            report="audit"
            label="Export these"
            query={search({
              // The list has everything unless a day is chosen, so the file does too.
              from: fromDay(shown.from) || '2020-01-01T00:00:00.000Z',
              to: fromDay(shown.to, 1),
              about: /^[\w@.+-]+$/.test(shown.id) ? shown.id : '',
              actor: shown.actor,
              words: q,
              outcome: ['ok', 'denied', 'failed'].includes(view) ? view : '',
            }).slice(1)}
          />
        )}
      </Head>
      <form action="/audit" className="card mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="q">
            Words
          </label>
          <input
            id="q"
            name="q"
            className="field"
            defaultValue={q}
            maxLength={80}
            placeholder="Action, record or reason"
          />
        </div>
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="actor">
            Staff email
          </label>
          <input id="actor" name="actor" className="field" defaultValue={shown.actor} />
        </div>
        <div>
          <label className="label" htmlFor="view">
            Result
          </label>
          <select id="view" name="view" className="field" defaultValue={view}>
            {VIEWS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="kind">
            About
          </label>
          <select id="kind" name="kind" className="field" defaultValue={kind}>
            <option value="">Anything</option>
            {options(SUBJECTS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="id">
            Record ID
          </label>
          <input id="id" name="id" className="field w-44" defaultValue={shown.id} />
        </div>
        {(['from', 'to'] as const).map((k) => (
          <div key={k}>
            <label className="label capitalize" htmlFor={k}>
              {k}
            </label>
            <input id={k} name={k} type="date" className="field w-40" defaultValue={shown[k]} />
          </div>
        ))}
        <button className="btn btn-navy">Show</button>
        <a className="btn" href="/audit">
          Clear
        </a>
      </form>
      <Table
        cols={['When', 'Who', 'What', 'Record', 'Before and after', 'Reason', 'Result']}
        count={d.rows.length}
        empty="No entries match."
      >
        {d.rows.map((r) => {
          const list = r.before === null && r.after === null ? [] : changes(r.before ?? {}, r.after ?? {});
          return (
            <tr key={r.id} className="align-top">
              <td className="whitespace-nowrap">{when(r.at)}</td>
              <td className="max-w-52 break-words">
                {r.actor}
                <div className="text-xs text-muted">
                  {[r.role && roleLabel(r.role), r.ip, r.device].filter(Boolean).join(' · ')}
                </div>
              </td>
              <td>
                <span className="font-semibold">{r.action}</span>
                {r.sensitive && (
                  <div className="mt-1">
                    <Chip tone="orange">Private details</Chip>
                  </div>
                )}
                {r.approvalId && <div className="mt-1 text-xs text-muted">{`Approval ${r.approvalId}`}</div>}
              </td>
              <td className="max-w-56 break-words">
                {r.subject ? (
                  <Record kind={r.subject.kind as Subject} id={r.subject.id}>
                    {r.target}
                  </Record>
                ) : (
                  r.target
                )}
              </td>
              <td className="max-w-72 text-[13px]">
                {list.length > 0 ? (
                  <details>
                    <summary className="link">{`${list.length} ${list.length === 1 ? 'value' : 'values'}`}</summary>
                    <ul className="mt-1 space-y-0.5 break-words">
                      {list.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  '–'
                )}
              </td>
              <td className="max-w-56 break-words text-[13px]">{r.reason ?? '–'}</td>
              <td>
                <Chip tone={tone(r.outcome)}>{r.outcome === 'ok' ? 'Done' : words(r.outcome)}</Chip>
              </td>
            </tr>
          );
        })}
      </Table>
      <Pager path="/audit" query={shown} total={d.total} pageSize={d.pageSize} />
    </>
  );
}

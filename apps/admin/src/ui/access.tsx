'use client';

import {
  ADMIN_POWER_CODES,
  ADMIN_POWER_KEYS,
  ADMIN_POWER_LABELS,
  ADMIN_SECTIONS,
  OWNER_ONLY,
  VIEW_ONLY_SECTIONS,
  type AdminPower,
  type AdminSection,
} from '@kiosk/shared-types';
import type { AdminRoleInfo } from '@kiosk/validation';
import { useRouter } from 'next/navigation';
import { Fragment, useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { SECTIONS, MENU } from '@/lib/format';
import { outcome } from '@/lib/outcome';
import { toast } from './toast';

interface Grant {
  sections: AdminSection[];
  manage: AdminSection[];
  powers: AdminPower[];
}
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
const PAGES = MENU.map((g) => ({
  name: g.name,
  // A page that borrows another part's permission is listed where that part is.
  list: g.items
    .flatMap((item) => [item, ...(item.more ?? [])])
    .flatMap((t) => (t.section && t.path === SECTIONS[t.section].path ? [t.section] : [])),
})).filter((g) => g.list.length);

/** Every permission, as boxes: what may be opened, what may be changed there, and the actions on top. */
function Matrix({
  value: v,
  most,
  locked,
  onChange,
}: {
  value: Grant;
  /** The most this role can be given. */
  most: Grant;
  locked: boolean;
  onChange: (value: Grant) => void;
}) {
  const box = (on: boolean, may: boolean, label: string, change: () => void) => (
    <input
      type="checkbox"
      className="size-4 accent-navy-mid"
      aria-label={label}
      checked={on}
      disabled={locked || (!may && !on)}
      onChange={change}
    />
  );
  // Changing needs opening, so ticking one ticks the other, and the other way round.
  const look = (s: AdminSection) =>
    onChange({ ...v, sections: flip(v.sections, s), manage: v.manage.filter((m) => m !== s) });
  const change = (s: AdminSection) =>
    onChange({
      ...v,
      manage: flip(v.manage, s),
      sections: v.sections.includes(s) ? v.sections : [...v.sections, s],
    });
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div>
        <p className="label">Pages</p>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col">Look</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {PAGES.map((g) => (
              <Fragment key={g.name}>
                <tr>
                  <th scope="colgroup" colSpan={3}>
                    {g.name}
                  </th>
                </tr>
                {g.list.map((s) => (
                  <tr key={s}>
                    <td>
                      {SECTIONS[s].label} <code className="text-xs text-muted">{s}</code>
                    </td>
                    <td>
                      {box(
                        v.sections.includes(s),
                        most.sections.includes(s),
                        `Look at ${SECTIONS[s].label}`,
                        () => look(s),
                      )}
                    </td>
                    <td>
                      {most.manage.includes(s) || v.manage.includes(s) ? (
                        box(v.manage.includes(s), true, `Change ${SECTIONS[s].label}`, () => change(s))
                      ) : (
                        <span className="text-muted">–</span>
                      )}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <p className="label">Actions, on top of the pages</p>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Allowed</th>
            </tr>
          </thead>
          <tbody>
            {ADMIN_POWER_KEYS.map((x) => (
              <tr key={x}>
                <td>
                  {ADMIN_POWER_LABELS[x]}
                  <code className="block text-xs text-muted">{ADMIN_POWER_CODES[x]}</code>
                </td>
                <td>
                  {box(v.powers.includes(x), most.powers.includes(x), ADMIN_POWER_LABELS[x], () =>
                    onChange({ ...v, powers: flip(v.powers, x) }),
                  )}
                  {!most.powers.includes(x) && !v.powers.includes(x) && (
                    <span className="ml-2 text-xs text-muted">Never for this role</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
const Problem = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="mt-2 font-semibold text-red-dark">
      {text}
    </p>
  ) : null;

/** What one role may do. The server refuses anything a role can never have. */
export function Access({ role: r, editable }: { role: AdminRoleInfo; editable: boolean }) {
  const start: Grant = { sections: r.sections, manage: r.manage, powers: r.powers };
  const [v, setV] = useState(start);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, begin] = useTransition();
  const router = useRouter();
  const owner = r.role === 'super_admin';
  const changed = !same(v.sections, r.sections) || !same(v.manage, r.manage) || !same(v.powers, r.powers);
  const save = (e: FormEvent) => {
    e.preventDefault();
    begin(async () => {
      const answer = await run('permissions.set', r.role, { ...v, reason });
      if (!answer.ok)
        return setError([answer.message, ...Object.values(answer.fields ?? {}).flat()].join(' '));
      setError('');
      setReason('');
      if ((answer.data as { waiting?: string }).waiting) setV(start);
      toast(outcome(answer.data, 'Saved. It applies from their next click.'));
      router.refresh();
    });
  };
  return (
    <form onSubmit={save}>
      {owner && <p className="mb-3 text-muted">Always everything, so nobody can be locked out.</p>}
      <Matrix
        value={v}
        most={{ sections: r.mostSections, manage: r.mostManage, powers: r.mostPowers }}
        locked={owner || !editable}
        onChange={setV}
      />
      {changed && (
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <div className="min-w-60 flex-1">
            <label className="label" htmlFor={`why-${r.role}`}>
              Reason
            </label>
            <input
              id={`why-${r.role}`}
              className="field"
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button type="button" className="btn" onClick={() => setV(start)}>
            Undo
          </button>
          <button className="btn btn-navy" disabled={busy || reason.trim().length < 3}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
      <Problem text={error} />
    </form>
  );
}

const MOST: Grant = {
  sections: [...ADMIN_SECTIONS],
  manage: ADMIN_SECTIONS.filter((s) => !VIEW_ONLY_SECTIONS.includes(s)),
  powers: ADMIN_POWER_KEYS.filter((p) => !OWNER_ONLY.includes(p)),
};
/** Starts with only the overview, or as a copy of another role. */
export function NewRole({ from }: { from: AdminRoleInfo[] }) {
  const [v, setV] = useState<Grant>({ sections: ['overview'], manage: [], powers: [] });
  const [text, setText] = useState({ name: '', note: '', reason: '' });
  const [error, setError] = useState('');
  const [busy, begin] = useTransition();
  const router = useRouter();
  const save = (e: FormEvent) => {
    e.preventDefault();
    begin(async () => {
      const answer = await run('role.add', undefined, { ...v, ...text });
      if (!answer.ok)
        return setError([answer.message, ...Object.values(answer.fields ?? {}).flat()].join(' '));
      toast('Role made. Give it to someone from their page.');
      router.push('/team/roles');
      router.refresh();
    });
  };
  return (
    <form onSubmit={save} className="card space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        {(
          [
            ['name', 'Name', 40, 'For example, Night dispatcher'],
            ['note', 'What it’s for', 160, 'You can leave this out'],
          ] as const
        ).map(([k, label, max, hint]) => (
          <div key={k}>
            <label className="label" htmlFor={k}>
              {label}
            </label>
            <input
              id={k}
              className="field"
              value={text[k]}
              maxLength={max}
              placeholder={hint}
              required={k === 'name'}
              onChange={(e) => setText({ ...text, [k]: e.target.value })}
            />
          </div>
        ))}
        <div>
          <label className="label" htmlFor="copy">
            Start from
          </label>
          <select
            id="copy"
            className="field"
            defaultValue=""
            onChange={(e) => {
              const r = from.find((x) => x.role === e.target.value);
              setV(
                r
                  ? { sections: r.sections, manage: r.manage, powers: r.powers }
                  : { sections: ['overview'], manage: [], powers: [] },
              );
            }}
          >
            <option value="">Nothing but the overview</option>
            {from.map((r) => (
              <option key={r.role} value={r.role}>
                A copy of {r.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="reason">
            Reason
          </label>
          <input
            id="reason"
            className="field"
            value={text.reason}
            maxLength={300}
            required
            placeholder="Kept in the audit log"
            onChange={(e) => setText({ ...text, reason: e.target.value })}
          />
        </div>
      </div>
      <Matrix value={v} most={MOST} locked={false} onChange={setV} />
      <Problem text={error} />
      <button
        className="btn btn-navy"
        disabled={busy || text.name.trim().length < 3 || text.reason.trim().length < 3}
      >
        {busy ? 'Saving…' : 'Make the role'}
      </button>
    </form>
  );
}

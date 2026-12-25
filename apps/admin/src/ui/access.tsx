'use client';

import {
  ADMIN_POWER_KEYS,
  ADMIN_POWER_LABELS,
  ADMIN_ROLE_LABELS,
  type AdminPower,
  type AdminSection,
} from '@kiosk/shared-types';
import type { adminPermissions } from '@kiosk/validation';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { SECTIONS, MENU, when } from '@/lib/format';
import { outcome } from '@/lib/outcome';
import { toast } from './toast';

type Role = z.output<typeof adminPermissions>['roles'][number];
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** What one role may open and do. The server refuses anything a role can never have. */
export function Access({ role: r }: { role: Role }) {
  const [sections, setSections] = useState<AdminSection[]>(r.sections);
  const [powers, setPowers] = useState<AdminPower[]>(r.powers);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const router = useRouter();
  const owner = r.role === 'super_admin';
  const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
  const changed = !same(sections, r.sections) || !same(powers, r.powers);
  const save = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const answer = await run('permissions.set', r.role, { sections, powers, reason });
      if (!answer.ok)
        return setError([answer.message, ...Object.values(answer.fields ?? {}).flat()].join(' '));
      setError('');
      setReason('');
      toast(outcome(answer.data, 'Saved. It applies from their next click.'));
      router.refresh();
    });
  };
  const Box = ({
    on,
    may,
    label,
    flipIt,
  }: {
    on: boolean;
    may: boolean;
    label: string;
    flipIt: () => void;
  }) => (
    <label className={`flex items-center gap-2 text-[13px] ${may ? '' : 'text-muted'}`}>
      <input
        type="checkbox"
        className="size-4 accent-navy"
        checked={on}
        disabled={!may || owner}
        onChange={flipIt}
      />
      {label}
    </label>
  );
  const pages = MENU.map((g) => ({
    name: g.name,
    // A page that borrows another part's permission is listed where that part is.
    list: g.items
      .flatMap((item) => [item, ...(item.more ?? [])])
      .flatMap((t) => (t.section && t.path === SECTIONS[t.section].path ? [t.section] : [])),
  })).filter((g) => g.list.length);
  return (
    <form onSubmit={save} className="card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>{ADMIN_ROLE_LABELS[r.role]}</h2>
        <p className="text-[13px] text-muted">
          {`${r.people} ${r.people === 1 ? 'person' : 'people'} · `}
          {r.changed
            ? `changed by ${r.changed.by}, ${when(r.changed.at)}: ${r.changed.reason}`
            : 'as it started'}
        </p>
      </div>
      {owner && (
        <p className="mt-1 text-[13px] text-muted">Always everything, so nobody can be locked out.</p>
      )}
      <div className="mt-3 grid gap-x-6 gap-y-4 lg:grid-cols-[3fr_2fr]">
        <fieldset>
          <legend className="label">Can open</legend>
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {pages.map((s) => (
              <div key={s.name}>
                <p className="mb-1 text-xs font-semibold text-muted">{s.name}</p>
                {s.list.map((x) => (
                  <Box
                    key={x}
                    on={sections.includes(x)}
                    may={r.mostSections.includes(x)}
                    label={SECTIONS[x].label}
                    flipIt={() => setSections(flip(sections, x))}
                  />
                ))}
              </div>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Can do</legend>
          <div className="space-y-1">
            {ADMIN_POWER_KEYS.map((x) => (
              <Box
                key={x}
                on={powers.includes(x)}
                may={r.mostPowers.includes(x)}
                label={ADMIN_POWER_LABELS[x]}
                flipIt={() => setPowers(flip(powers, x))}
              />
            ))}
          </div>
        </fieldset>
      </div>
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
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSections(r.sections);
              setPowers(r.powers);
            }}
          >
            Undo
          </button>
          <button className="btn btn-navy" disabled={busy || reason.trim().length < 3}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 font-semibold text-red">
          {error}
        </p>
      )}
    </form>
  );
}

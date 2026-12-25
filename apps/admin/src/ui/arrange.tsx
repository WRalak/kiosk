'use client';

import type { AdminDashboard } from '@kiosk/validation';
import { ArrowDown, ArrowUp, SlidersHorizontal } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { run } from '@/lib/actions';
import { toast } from './toast';

type Row = { key: string; label: string; hidden: boolean };
interface Group {
  title: string;
  rows: Row[];
}

/** Sorts and hides one's own figures. The server refuses one the role doesn't have. */
export function Arrange({ groups, hidden }: Pick<AdminDashboard, 'groups' | 'hidden'>) {
  const start: Group[] = [
    ...groups.map((g) => ({
      title: g.title,
      rows: g.widgets.map((w) => ({ key: w.key, label: w.label, hidden: false })),
    })),
    ...(hidden.length ? [{ title: 'Hidden', rows: hidden.map((h) => ({ ...h, hidden: true })) }] : []),
  ];
  const [list, setList] = useState(start);
  const [error, setError] = useState('');
  const [busy, begin] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const edit = (g: number, change: (rows: Row[]) => Row[]) =>
    setList(list.map((x, i) => (i === g ? { ...x, rows: change(x.rows) } : x)));
  const move = (g: number, at: number, by: 1 | -1) =>
    edit(g, (rows) => {
      const next = [...rows];
      [next[at], next[at + by]] = [next[at + by]!, next[at]!];
      return next;
    });
  const save = (rows: Row[]) =>
    begin(async () => {
      const answer = await run('dashboard.layout', undefined, {
        order: rows.map((r) => r.key),
        hidden: rows.filter((r) => r.hidden).map((r) => r.key),
      });
      if (!answer.ok) return setError(answer.message);
      dialog.current?.close();
      toast('Your dashboard is saved');
      router.refresh();
    });
  return (
    <>
      <button
        type="button"
        className="btn btn-small"
        onClick={() => {
          setList(start);
          setError('');
          dialog.current?.showModal();
        }}
      >
        <SlidersHorizontal size={15} aria-hidden />
        Arrange
      </button>
      <dialog
        ref={dialog}
        aria-label="Arrange your dashboard"
        className="m-auto max-h-[85vh] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-6 backdrop:bg-ink/50"
      >
        <h2 className="text-lg">Arrange your dashboard</h2>
        <p className="mt-1 text-[13px] text-muted">
          Only you see this. It can’t add a figure your role doesn’t have.
        </p>
        {list.map((group, g) => (
          <fieldset key={group.title} className="mt-4">
            <legend className="label">{group.title}</legend>
            <ul className="divide-y divide-line">
              {group.rows.map((r, i) => (
                <li key={r.key} className="flex items-center gap-2 py-1">
                  <label className="flex min-h-9 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-4 accent-navy-mid"
                      checked={!r.hidden}
                      onChange={() =>
                        edit(g, (rows) =>
                          rows.map((x) => (x.key === r.key ? { ...x, hidden: !x.hidden } : x)),
                        )
                      }
                    />
                    {r.label}
                  </label>
                  {(
                    [
                      [-1, ArrowUp, 'up', i === 0],
                      [1, ArrowDown, 'down', i === group.rows.length - 1],
                    ] as const
                  ).map(([by, Icon, way, end]) => (
                    <button
                      key={way}
                      type="button"
                      className="rounded-lg border border-line p-2 disabled:opacity-40"
                      aria-label={`Move ${r.label} ${way}`}
                      disabled={end}
                      onClick={() => move(g, i, by)}
                    >
                      <Icon size={15} aria-hidden />
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
        {error && (
          <p role="alert" className="mt-3 font-semibold text-red-dark">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => save([])}>
            Back to standard
          </button>
          <button type="button" className="btn btn-small" onClick={() => dialog.current?.close()}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-small btn-navy"
            disabled={busy}
            onClick={() => save(list.flatMap((x) => x.rows))}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </dialog>
    </>
  );
}

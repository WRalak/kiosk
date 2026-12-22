'use client';

import { CONFIG, ESTATES, type ConfigKey } from '@kiosk/shared';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { BY_ESTATE, DAYS, EMPTY_OK, FIELD, NEW_ROW } from '@/lib/config';
import { words } from '@/lib/format';
import { toast } from './toast';

type Json = Record<string, unknown>;
type Change = (value: unknown) => void;

/** Builds the form from the current value and checks it with the same rules the API uses. */
export function ConfigEditor({ name, value }: { name: ConfigKey; value: Json }) {
  const [draft, setDraft] = useState<Json>(value);
  const [from, setFrom] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, start] = useTransition();
  const router = useRouter();
  const save = (e: FormEvent) => {
    e.preventDefault();
    const checked = CONFIG[name].safeParse(draft);
    if (!checked.success)
      return setErrors(
        checked.error.issues.map(
          (i) =>
            `${i.path.map((p) => (typeof p === 'number' ? `row ${p + 1}` : (FIELD[String(p)] ?? p))).join(' › ')}: ${i.message}`,
        ),
      );
    setErrors([]);
    start(async () => {
      const result = await run('settings.set', name, {
        value: checked.data,
        ...(from && { effectiveFrom: new Date(`${from}:00+03:00`).toISOString() }),
        ...(note && { note }),
      });
      if (!result.ok) return setErrors([result.message, ...Object.values(result.fields ?? {}).flat()]);
      toast(from ? 'Scheduled' : 'Saved. It applies to new orders from now.');
      router.push('/settings');
    });
  };
  return (
    <form onSubmit={save} className="card space-y-5">
      <Fields path={name} value={draft} onChange={(v) => setDraft(v as Json)} />
      <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="from">
            Starts
          </label>
          <input
            id="from"
            type="datetime-local"
            className="field"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <p className="mt-1 text-xs text-muted">Leave empty to start now. Kenyan time.</p>
        </div>
        <div>
          <label className="label" htmlFor="note">
            Why (kept in the history)
          </label>
          <input
            id="note"
            className="field"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {errors.length > 0 && (
        <ul role="alert" className="font-semibold text-red">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <button className="btn btn-navy" disabled={busy}>
        {busy ? 'Saving…' : 'Save new version'}
      </button>
    </form>
  );
}

function Fields({ path, value, onChange }: { path: string; value: Json; onChange: Change }) {
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {Object.entries(value).map(([key, v]) => (
        <Field
          key={key}
          path={`${path}.${key}`}
          name={key}
          value={v}
          onChange={(next) => onChange({ ...value, [key]: next })}
        />
      ))}
    </div>
  );
}
function Field({
  path,
  name,
  value,
  onChange,
}: {
  path: string;
  name: string;
  value: unknown;
  onChange: Change;
}) {
  const id = useId();
  const label = FIELD[name] ?? words(name);
  if (typeof value === 'boolean')
    return (
      <label className="flex min-h-11 items-center gap-2.5 self-end font-semibold">
        <input
          type="checkbox"
          className="size-4.5 accent-navy"
          checked={value}
          onChange={(e) => onChange(e.target.checked)}
        />
        {label}
      </label>
    );
  if (BY_ESTATE.has(name))
    return (
      <fieldset className="sm:col-span-2">
        <legend className="label">{label}</legend>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {ESTATES.map((estate) => (
            <label key={estate} className="text-[13px]">
              {estate}
              <Num
                value={(value as Json)[estate] ?? null}
                onChange={(n) => {
                  const next = { ...(value as Json), [estate]: n };
                  if (n === null || n === 0) delete next[estate];
                  onChange(next);
                }}
                empty
              />
            </label>
          ))}
        </div>
      </fieldset>
    );
  if (Array.isArray(value)) return <Rows path={path} label={label} rows={value} onChange={onChange} />;
  if (value !== null && typeof value === 'object')
    return (
      <fieldset className="rounded-xl border border-line p-4 sm:col-span-2">
        <legend className="px-1 font-head font-bold">{label}</legend>
        <Fields path={path} value={value as Json} onChange={onChange} />
      </fieldset>
    );
  const options =
    name === 'mode'
      ? [
          ['distance', 'By distance'],
          ['zone', 'By estate'],
        ]
      : name === 'businessDay'
        ? DAYS.map((d, i) => [String(i), d])
        : null;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {options ? (
        <select
          id={id}
          className="field"
          value={String(value)}
          onChange={(e) => onChange(name === 'mode' ? e.target.value : Number(e.target.value))}
        >
          {options.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      ) : typeof value === 'number' || value === null ? (
        <Num id={id} value={value} onChange={onChange} empty={EMPTY_OK.has(name)} />
      ) : (
        <input
          id={id}
          type={/^\d\d:\d\d$/.test(String(value)) ? 'time' : 'text'}
          className="field"
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
/** Keeps what was typed, so "1." and an empty box don't jump while someone is typing. */
function Num({
  id,
  value,
  onChange,
  empty,
}: {
  id?: string;
  value: unknown;
  onChange: Change;
  empty?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <input
      id={id}
      className="field tabular-nums"
      inputMode="decimal"
      required={!empty}
      pattern="\d+(\.\d+)?"
      title="A number, such as 50"
      value={text}
      onChange={(e) => {
        const t = e.target.value.trim();
        setText(t);
        onChange(t === '' ? null : Number(t));
      }}
    />
  );
}
function Rows({
  path,
  label,
  rows,
  onChange,
}: {
  path: string;
  label: string;
  rows: unknown[];
  onChange: Change;
}) {
  // Keys stay with their row, so removing one doesn't show another row's typing.
  const [keys, setKeys] = useState(() => rows.map((_, i) => i));
  const [next, setNext] = useState(rows.length);
  const simple = !(path in NEW_ROW);
  return (
    <fieldset className="sm:col-span-2">
      <legend className="label">{label}</legend>
      <div className="space-y-2">
        {rows.map((row, i) => (
          <div key={keys[i]} className="flex items-end gap-2">
            <div className="flex-1">
              {simple ? (
                <input
                  className="field"
                  aria-label={`${label}, ${i + 1}`}
                  maxLength={80}
                  value={String(row)}
                  onChange={(e) => onChange(rows.map((r, n) => (n === i ? e.target.value : r)))}
                />
              ) : (
                <div className="grid gap-2 sm:grid-cols-3">
                  {Object.entries(row as Json).map(([k, v]) => (
                    <Field
                      key={k}
                      path={`${path}.${k}`}
                      name={k}
                      value={v}
                      onChange={(x) =>
                        onChange(rows.map((r, n) => (n === i ? { ...(r as Json), [k]: x } : r)))
                      }
                    />
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn"
              aria-label={`Remove row ${i + 1}`}
              onClick={() => {
                onChange(rows.filter((_, n) => n !== i));
                setKeys(keys.filter((_, n) => n !== i));
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            onChange([...rows, simple ? '' : NEW_ROW[path]]);
            setKeys([...keys, next]);
            setNext(next + 1);
          }}
        >
          Add a row
        </button>
      </div>
    </fieldset>
  );
}

'use client';

import {
  here,
  LANGUAGES,
  PAYMENT_LABELS,
  READY_LANGUAGES,
  type Estate,
  type PaymentMethod,
} from '@kiosk/shared-types';
import { fromLocal, MARGIN_KEYS, marginTable, subsidyCovers, type MarginConfigs } from '@kiosk/utilities';
import { CONFIG, type ConfigKey, type previewResponse } from '@kiosk/validation';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { BY_ESTATE, changes, DAYS, EMPTY_OK, FIELD, fieldName, NEW_ROW } from '@/lib/config';
import { inMoney, words } from '@/lib/format';
import { outcome } from '@/lib/outcome';
import { useMay, usePower, useZones } from './country';
import { Margins } from './margins';
import { toast } from './toast';

/** Lists where each item is one of a few, shown as boxes to tick. Methods without a provider can't be ticked at all. */
const MANY: Record<string, (zones: ReturnType<typeof useZones>) => [string | number, string][]> = {
  'checkout.methods': () =>
    Object.entries(here().payments).flatMap(([m, provider]) =>
      provider ? [[m, PAYMENT_LABELS[m as PaymentMethod]]] : [],
    ),
  'languages.on': () => READY_LANGUAGES.map((l) => [l, LANGUAGES[l].name]),
  'restricted.places.except': (zones) => zones.map((z) => [z.estate, z.estate]),
  'restricted.places.hours.days': () => DAYS.map((d, i) => [i, d]),
};
const LONG = new Set(['terms', 'source']);
const typeOf = (name: string, value: string) =>
  ['checkedOn', 'reviewBy'].includes(name)
    ? 'date'
    : ['from', 'to'].includes(name) || /^\d\d:\d\d$/.test(value)
      ? 'time'
      : 'text';
type Json = Record<string, unknown>;
type Change = (value: unknown) => void;

export interface Pricing {
  configs: MarginConfigs;
  zones: { estate: Estate; fee: number }[];
  /** Subsidy already used this day or month. */
  used: number;
}
/** What deliveries would make with the values being typed. The API works it out again before saving. */
function preview(name: ConfigKey, draft: Json, pricing: Pricing | undefined) {
  if (!pricing || !(MARGIN_KEYS as readonly string[]).includes(name)) return null;
  const checked = CONFIG[name].safeParse(draft);
  if (!checked.success) return null;
  const configs = { ...pricing.configs, [name]: checked.data } as MarginConfigs;
  const { subsidy } = configs.deliveryMargin;
  // Changing how often the budget starts again starts a new count.
  const used = subsidy.period === pricing.configs.deliveryMargin.subsidy.period ? pricing.used : 0;
  const rows = marginTable(configs, pricing.zones);
  return {
    rows,
    losing: rows.filter((r) => r.margin < 0),
    refused: rows
      .filter((r) => !subsidyCovers(configs.deliveryMargin, used, r.shortfall))
      .map((r) => r.label),
  };
}

type Check = z.output<typeof previewResponse>;
/** Builds the form from the current value and checks it with the same rules the API uses. */
export function ConfigEditor({
  name,
  value,
  pricing,
  saved,
}: {
  name: ConfigKey;
  value: Json;
  pricing?: Pricing;
  /** A draft to carry on with. */
  saved?: { id: string; value: Json; from: string; note: string } | undefined;
}) {
  const [draft, setDraft] = useState<Json>(saved?.value ?? value);
  const [from, setFrom] = useState(saved?.from ?? '');
  const [note, setNote] = useState(saved?.note ?? '');
  const [check, setCheck] = useState<Check | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, start] = useTransition();
  const router = useRouter();
  const [mayAll, mayRestrict] = [useMay('settings.set'), usePower('restricted')];
  const mayChange = name === 'restricted' ? mayRestrict : mayAll;
  const [acceptLoss, setAcceptLoss] = useState(false);
  const margins = preview(name, draft, pricing);
  /** Checks the form here, then hands the values on. */
  const withValues = (work: (value: Json) => Promise<void>) => {
    const checked = CONFIG[name].safeParse(draft);
    if (!checked.success)
      return setErrors(
        checked.error.issues.map(
          (i) =>
            `${i.path.map((p) => (typeof p === 'number' ? `row ${p + 1}` : (FIELD[String(p)] ?? p))).join(' › ')}: ${i.message}`,
        ),
      );
    setErrors([]);
    start(() => work(checked.data as Json));
  };
  const when = from ? { effectiveFrom: fromLocal(from.slice(0, 10), from.slice(11, 16)).toISOString() } : {};
  const fail = (r: { message: string; fields?: Record<string, string[]> }) =>
    setErrors([r.message, ...Object.values(r.fields ?? {}).flat()]);
  const look = (e: FormEvent) => {
    e.preventDefault();
    withValues(async (value) => {
      const answer = await run('settings.preview', name, { value, ...when });
      if (!answer.ok) return fail(answer);
      setCheck(answer.data as Check);
    });
  };
  const publish = () =>
    withValues(async (value) => {
      const answer = await run('settings.set', name, {
        value,
        ...when,
        note,
        ...((margins?.losing.length || check?.losing.length) && { acceptLoss }),
      });
      if (!answer.ok) return fail(answer);
      toast(outcome(answer.data, from ? 'Scheduled' : 'Published. It applies to new orders from now.'));
      if (saved && !(answer.data as { waiting?: string }).waiting) await run('draft.discard', saved.id, {});
      router.push('/settings');
    });
  const keep = () =>
    withValues(async (value) => {
      const answer = await run('draft.save', undefined, { key: name, value, ...when, reason: note });
      if (!answer.ok) return fail(answer);
      if (saved) await run('draft.discard', saved.id, {});
      toast('Draft saved. Nothing has changed yet.');
      router.push('/settings');
    });
  return (
    <form onSubmit={look} className="card space-y-5">
      <Fields
        path={name}
        value={draft}
        onChange={(v) => {
          setDraft(v as Json);
          // Agreeing to one set of losses isn't agreeing to the next.
          setAcceptLoss(false);
          setCheck(null);
        }}
      />
      {margins && (
        <section className="space-y-3 border-t border-line pt-5">
          <h2>What each delivery makes with these values</h2>
          {margins.losing.length > 0 && (
            <div role="alert" className="rounded-xl border border-red bg-red-tint p-4">
              <p className="font-semibold text-red-dark">
                {`KIOSK loses money on ${margins.losing.length} of these ${margins.rows.length} kinds of delivery.`}
              </p>
              <p className="mt-1 text-[13px]">
                {margins.refused.length === 0
                  ? 'The promotional subsidy pays the difference until its budget runs out. After that, these orders are refused.'
                  : 'Orders marked Refused can’t be placed. Raise the delivery fee, lower rider pay, or set a subsidy that covers them.'}
              </p>
              <label className="mt-3 flex min-h-11 items-center gap-2.5 font-semibold">
                <input
                  type="checkbox"
                  className="size-4.5 accent-navy-mid"
                  checked={acceptLoss}
                  onChange={(e) => setAcceptLoss(e.target.checked)}
                />
                I understand these deliveries lose money
              </label>
            </div>
          )}
          <Margins rows={margins.rows} refused={margins.refused} />
          <p className="text-xs text-muted">
            Each row is its worst distance, with one order on the trip, paid by M-Pesa and no surge. Orders
            that share a trip cost less.
            {margins.rows.every((r) => r.processing === 0 && r.operating === 0) &&
              ' Processing and running costs are still set to 0, so real margins are lower than shown.'}
          </p>
        </section>
      )}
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
            onChange={(e) => {
              setFrom(e.target.value);
              setCheck(null);
            }}
          />
          <p className="mt-1 text-xs text-muted">{`Leave empty to start now. ${here().name} time.`}</p>
        </div>
        <div>
          <label className="label" htmlFor="note">
            Reason (kept in the history)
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
        <ul role="alert" className="font-semibold text-red-dark">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {check && (
        <section aria-label="Preview" className="rounded-xl border border-navy-mid bg-navy-tint p-4">
          <h2 className="mb-2">What will change</h2>
          {check.changes.length ? (
            <ul className="list-disc space-y-1 pl-5 font-semibold">
              {changes(value, draft).map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : (
            <p>Nothing. These are the values in force.</p>
          )}
          {check.losing.length > 0 && !margins?.losing.length && (
            <label className="mt-3 flex items-center gap-2.5 font-semibold text-red-dark">
              <input
                type="checkbox"
                className="size-4.5 accent-navy-mid"
                checked={acceptLoss}
                onChange={(e) => setAcceptLoss(e.target.checked)}
              />
              {`These deliveries would lose money: ${check.losing.join('; ')}. I accept that.`}
            </label>
          )}
          <p className="mt-2 text-[13px]">
            {check.needsSecond
              ? 'This needs a second person. Nothing changes until they approve it.'
              : 'It takes effect as soon as it starts.'}{' '}
            Orders already placed keep their figures.
          </p>
        </section>
      )}
      {!mayChange && <p className="text-muted">You can look at these values. Your role can’t change them.</p>}
      <div className="flex flex-wrap gap-2" hidden={!mayChange}>
        {check && check.changes.length > 0 ? (
          <button
            type="button"
            className="btn btn-navy"
            onClick={() =>
              note.trim().length < 3
                ? toast('Give a reason before you publish.')
                : (margins?.losing.length || check.losing.length) && !acceptLoss
                  ? toast(
                      'Some deliveries would lose money. Tick the box to accept that, or change the prices.',
                    )
                  : publish()
            }
            disabled={busy}
          >
            {busy ? 'Working…' : check.needsSecond ? 'Ask for approval' : from ? 'Schedule it' : 'Publish'}
          </button>
        ) : (
          <button className="btn btn-navy" disabled={busy}>
            {busy ? 'Working…' : 'See what will change'}
          </button>
        )}
        <button type="button" className="btn" onClick={keep} disabled={busy}>
          Save as a draft
        </button>
        {check && note.trim().length < 3 && (
          <p className="self-center text-[13px] text-muted">Give a reason before you publish.</p>
        )}
      </div>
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
  const zones = useZones();
  const label = inMoney(fieldName(path, name) ?? words(name));
  const picks = MANY[path]?.(zones);
  if (typeof value === 'boolean')
    return (
      <label className="flex min-h-11 items-center gap-2.5 self-end font-semibold">
        <input
          type="checkbox"
          className="size-4.5 accent-navy-mid"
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
          {zones.map(({ estate }) => (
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
  if (picks) {
    const on = value as (string | number)[];
    return (
      <fieldset className="sm:col-span-2">
        <legend className="label">{label}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {picks.map(([key, text]) => (
            <label key={key} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-4.5 accent-navy-mid"
                checked={on.includes(key)}
                onChange={(e) => onChange(e.target.checked ? [...on, key] : on.filter((k) => k !== key))}
              />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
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
        : name === 'period'
          ? [
              ['day', 'Every day'],
              ['month', 'Every month'],
            ]
          : name === 'region'
            ? ['', ...new Set(zones.map((z) => z.region))].map((r) => [r, r || 'Choose'])
            : null;
  if (LONG.has(name))
    return (
      <div className="sm:col-span-2">
        <label className="label" htmlFor={id}>
          {label}
        </label>
        <textarea
          id={id}
          className="field"
          rows={name === 'terms' ? 8 : 3}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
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
          onChange={(e) => onChange(name === 'businessDay' ? Number(e.target.value) : e.target.value)}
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
          type={typeOf(name, String(value))}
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

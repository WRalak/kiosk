'use client';

import type { linkMade, newLogin, trailResponse } from '@kiosk/validation';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import type { z } from 'zod';
import { lookup, run } from '@/lib/actions';
import type { ActionName } from '@/lib/actions-list';
import { copyFrom, newKey } from '@/lib/browser';
import { isShown, toBody, type FieldSpec, type Values } from '@/lib/fields';
import { inMoney, ksh, when } from '@/lib/format';
import { outcome } from '@/lib/outcome';
import { useMay, useZones } from './country';
import { toast } from './toast';
import { Trail } from './trail';

/** Answers that are something to read, not something done. */
const SHOWN: Partial<Record<ActionName, string>> = {
  reveal: 'Private details',
  'dispute.trail': 'Where the rider went',
};
type Kind = 'plain' | 'navy' | 'green' | 'red' | 'yellow';
interface Props {
  action: ActionName;
  id?: string;
  label: string;
  /** Always sent, whatever is typed. */
  fixed?: Record<string, unknown>;
  fields?: FieldSpec[];
  title?: string;
  note?: ReactNode;
  yes?: string;
  done?: string;
  kind?: Kind;
  small?: boolean;
  /** Why it can't be used yet. It is shown when somebody presses it, so no button is silent. */
  why?: string | false | undefined;
  /** Adds a one-time key, so a double click or a retry can't record the same thing twice. */
  once?: boolean;
  icon?: ReactNode;
  /** Where the new record is shown, without its id. */
  goTo?: string;
}
const CLASS: Record<Kind, string> = {
  plain: '',
  navy: 'btn-navy',
  green: 'btn-green',
  red: 'btn-red',
  yellow: 'btn-yellow',
};

/** One button and what it does. With a title it asks first; every answer comes from the server. */
export function Act(props: Props) {
  const { action, id, label, fixed, title, done, kind = 'plain', small = true, why, icon } = props;
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const router = useRouter();
  if (!useMay(action)) return null;
  const go = () => {
    // Opened now, while the click still counts, or the browser blocks it as a pop-up.
    const isLink = action.startsWith('document.') || ['order.photo', 'licence.open'].includes(action);
    const tab = isLink ? window.open('', '_blank') : null;
    start(async () => {
      const result = await run(action, id, fixed);
      if (!result.ok) {
        tab?.close();
        return toast(result.message);
      }
      if (tab) {
        tab.opener = null;
        tab.location.replace((result.data as { url: string }).url);
        return;
      }
      toast(outcome(result.data, done));
      router.refresh();
    });
  };
  return (
    <>
      <button
        type="button"
        className={`btn ${small ? 'btn-small' : ''} ${CLASS[kind]} ${why ? 'opacity-50' : ''}`}
        disabled={busy}
        aria-disabled={why ? true : undefined}
        title={why || undefined}
        aria-busy={busy}
        onClick={() => (why ? toast(why) : title ? setOpen(true) : go())}
      >
        {icon}
        {busy ? 'Working…' : label}
      </button>
      {open && <Ask {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function Ask({
  action,
  id,
  fixed,
  fields = [],
  title,
  note,
  yes,
  done,
  kind,
  once,
  label,
  goTo,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [key] = useState(newKey);
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.name,
        f.type === 'checkbox'
          ? Boolean(f.value)
          : f.type === 'estates' || f.type === 'many'
            ? ((f.value as string[] | undefined) ?? [])
            : String(f.value ?? f.options?.[0]?.[0] ?? ''),
      ]),
    ),
  );
  const [error, setError] = useState<{ message: string; fields?: Record<string, string[]> } | null>(null);
  const [result, setResult] = useState<unknown>(null);
  const [busy, start] = useTransition();
  useEffect(() => dialog.current?.showModal(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { body, missing } = toBody(fields, values);
    if (missing.length)
      return setError({
        message: 'Fill in every field.',
        fields: Object.fromEntries(missing.map((m) => [m, ['Fill this in']])),
      });
    start(async () => {
      const answer = await run(action, id, { ...fixed, ...body, ...(once && { key }) });
      if (!answer.ok) return setError(answer);
      const file = answer.data as { base64?: string; filename: string; contentType: string } | null;
      if (file?.base64) {
        const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: file.contentType }));
        Object.assign(document.createElement('a'), { href: url, download: file.filename }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      if (['staff.reset', 'invite.resend', 'payouts.approve', 'reveal', 'dispute.trail'].includes(action))
        setResult(answer.data);
      else {
        toast(outcome(answer.data, done));
        onClose();
      }
      if (goTo && (answer.data as { id?: string }).id)
        router.push(`${goTo}/${(answer.data as { id: string }).id}`);
      router.refresh();
    });
  };
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl p-0 backdrop:bg-ink/50"
    >
      <div className="flex items-start justify-between gap-3 px-6 pt-5">
        <h2 className="text-lg">{result ? (SHOWN[action] ?? 'That’s done') : title}</h2>
        <button type="button" className="p-1" aria-label="Close" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {result ? (
        <div className="px-6 pt-2 pb-6">
          <Result data={result} />
          <button type="button" className="btn btn-navy mt-5 w-full" onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 px-6 pt-2 pb-6">
          {note && <div className="text-muted">{note}</div>}
          {fields
            .filter((f) => isShown(f, values))
            .map((f) => (
              <Input
                key={f.name}
                spec={f}
                value={values[f.name]!}
                onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))}
                error={error?.fields?.[f.name]?.[0]}
              />
            ))}
          {error && (
            <p role="alert" className="font-semibold text-red-dark">
              {error.message}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              className={`btn ${CLASS[kind === 'plain' || !kind ? 'navy' : kind]}`}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? 'Working…' : (yes ?? label)}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

export function Input({
  spec: f,
  value,
  onChange,
  error,
}: {
  spec: FieldSpec;
  value: Values[string];
  onChange: (value: Values[string]) => void;
  error?: string | undefined;
}) {
  const zones = useZones();
  const id = useId();
  const label = inMoney(f.label);
  const about = f.note || error ? `${id}-note` : undefined;
  const common = {
    id,
    'aria-describedby': about,
    'aria-invalid': error ? true : undefined,
    className: `field ${error ? 'border-red' : ''}`,
  };
  const text = String(value);
  const change = (e: { target: { value: string } }) => onChange(e.target.value);
  if (f.type === 'checkbox')
    return (
      <label className="flex items-start gap-2.5 font-semibold">
        <input
          type="checkbox"
          className="mt-0.5 size-4.5 accent-navy-mid"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          {label}
          {f.note && <span className="block text-xs font-normal text-muted">{f.note}</span>}
        </span>
      </label>
    );
  if (f.type === 'estates' || f.type === 'many') {
    const on = value as string[];
    const all = f.options ?? zones.map((z) => [z.estate, z.estate] as const);
    return (
      <fieldset>
        <legend className="label">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {all.map(([e, name]) => (
            <label key={e} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-navy-mid"
                checked={on.includes(e)}
                onChange={(x) => onChange(x.target.checked ? [...on, e] : on.filter((o) => o !== e))}
              />
              {name}
            </label>
          ))}
        </div>
        {f.note && <p className="mt-1 text-xs text-muted">{f.note}</p>}
      </fieldset>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {f.type === 'textarea' ? (
        <textarea {...common} value={text} onChange={change} maxLength={f.max ?? 400} />
      ) : f.type === 'select' ? (
        <select {...common} value={text} onChange={change}>
          {f.options!.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      ) : f.type === 'lookup' ? (
        <Lookup id={id} kind={f.kind!} onPick={onChange} />
      ) : (
        <input
          {...common}
          type={
            { date: 'date', datetime: 'datetime-local', password: 'password' }[f.type as string] ?? 'text'
          }
          inputMode={f.type === 'number' ? 'decimal' : undefined}
          autoComplete="off"
          value={text}
          onChange={change}
          maxLength={f.max ?? 200}
        />
      )}
      {(error ?? f.note) && (
        <p id={about} className={`mt-1 text-xs ${error ? 'font-semibold text-red-dark' : 'text-muted'}`}>
          {error ?? f.note}
        </p>
      )}
    </div>
  );
}

/** Finds a business, rider or customer by name and gives back its id. */
export function Lookup({
  id,
  kind,
  name,
  start = '',
  onPick,
}: {
  id: string;
  kind: 'business' | 'rider' | 'customer';
  name?: string;
  start?: string;
  onPick?: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(start);
  const [options, setOptions] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (q.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => void lookup(kind, q).then((found) => !stale && setOptions(found)), 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, kind]);
  return (
    <>
      <input
        id={id}
        className="field"
        list={`${id}-list`}
        autoComplete="off"
        placeholder={picked && !q ? 'Chosen. Type to change.' : 'Type a name'}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          const match = options.find((o) => o.label === e.target.value)?.id ?? '';
          setPicked(match);
          onPick?.(match);
        }}
      />
      <datalist id={`${id}-list`}>
        {options.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>
      {name && picked && <input type="hidden" name={name} value={picked} />}
    </>
  );
}

export function Result({ data }: { data: unknown }) {
  if (data && typeof data === 'object' && 'results' in data) {
    const { results } = data as { results: { id: string; status: string; message: string | null }[] };
    const sent = results.filter((r) => r.status === 'sending' || r.status === 'paid').length;
    return (
      <>
        <p className="font-semibold">
          {sent} of {results.length} sent to M-Pesa.
        </p>
        <p className="mt-1 text-muted">Each is marked paid only when Safaricom confirms it.</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {[...new Set(results.flatMap((r) => r.message ?? []))].map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </>
    );
  }
  if (data && typeof data === 'object' && 'points' in data)
    return <Trail of={data as z.output<typeof trailResponse>} />;
  if (data && typeof data === 'object' && 'fields' in data) {
    const { fields } = data as { fields: { label: string; value: string }[] };
    return (
      <>
        <dl className="divide-y divide-line">
          {fields.map((f) => (
            <div key={f.label} className="py-2">
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className="font-semibold break-words select-all">{f.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted">
          This look was recorded with your reason. It closes with this box.
        </p>
      </>
    );
  }
  if (data && typeof data === 'object' && 'emailed' in data)
    return <PassOn made={data as z.output<typeof linkMade>} />;
  const login = data as z.output<typeof newLogin>;
  return (
    <div className="space-y-3">
      <p>Shown once. Pass these on in person or over a call, not by email.</p>
      {(
        [
          ['Email', login.email],
          ['Password', login.password],
        ] as const
      ).map(([k, v]) => (
        <div key={k}>
          <p className="text-xs text-muted">{k}</p>
          <p className="font-mono text-sm font-semibold break-all select-all">{v}</p>
        </div>
      ))}
      <p className="text-muted">
        Within 24 hours they choose “First time here?” on the sign-in page and scan the code with an
        authenticator app. After that they choose their own password.
      </p>
    </div>
  );
}

/** A link that opens an account. It goes by email when that is set up, and otherwise by hand. */
function PassOn({ made }: { made: z.output<typeof linkMade> }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = useRef<HTMLParagraphElement>(null);
  if (!made.link)
    return (
      <p>
        {made.emailed ? (
          <>
            Sent to <strong>{made.email}</strong>. The link works once, until {when(made.expiresAt)}.
          </>
        ) : (
          'No email could be sent. Send the invitation again to see its link.'
        )}
      </p>
    );
  // After the # nothing reaches a server or its logs.
  const address = `${window.location.origin}/${made.link.page}#${made.link.token}`;
  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-orange-tint p-3 font-semibold">
        {made.problem ?? 'KIOSK can’t send email yet, so pass this link on yourself.'}
      </p>
      <div>
        <p className="text-xs text-muted">Link for {made.email}</p>
        <p ref={link} className="font-mono text-sm font-semibold break-all select-all">
          {address}
        </p>
      </div>
      <button
        type="button"
        className="btn btn-small"
        onClick={() => void copyFrom(link.current!).then(setCopied)}
      >
        {copied ? 'Copied' : copied === false ? 'Selected: press Ctrl+C' : 'Copy link'}
      </button>
      <p className="text-muted">
        Shown once. It works once, until {when(made.expiresAt)}. Give it only to them: whoever opens it
        chooses the password. Because you’ve seen it, KIOSK counts the two of you as one person for approvals.
      </p>
    </div>
  );
}

/** Tick boxes for a batch, with the total of what is ticked. */
export function PickPayouts({ rows }: { rows: { id: string; net: number }[] }) {
  const [on, setOn] = useState<string[]>([]);
  const all = rows.map((r) => r.id).slice(0, 50);
  useEffect(() => {
    const boxes = document.querySelectorAll<HTMLInputElement>('input[data-payout]');
    const change = () => setOn([...boxes].filter((b) => b.checked).map((b) => b.dataset.payout!));
    boxes.forEach((b) => b.addEventListener('change', change));
    return () => boxes.forEach((b) => b.removeEventListener('change', change));
  }, [rows]);
  const tick = (value: boolean) => {
    document.querySelectorAll<HTMLInputElement>('input[data-payout]').forEach((b) => {
      b.checked = value && all.includes(b.dataset.payout!);
    });
    setOn(value ? all : []);
  };
  const chosen = rows.filter((r) => on.includes(r.id));
  const total = chosen.reduce((sum, r) => sum + r.net, 0);
  return (
    <>
      {rows.length > 0 && (
        <button type="button" className="btn btn-small" onClick={() => tick(!chosen.length)}>
          {chosen.length ? 'Clear' : `Select all ${all.length}`}
        </button>
      )}
      <Act
        action="payouts.approve"
        kind="green"
        label={chosen.length ? `Approve ${chosen.length} · ${ksh(total)}` : 'Approve'}
        why={!chosen.length && (rows.length ? 'Tick the payouts to send first.' : 'No payouts are waiting.')}
        fixed={{ ids: chosen.map((r) => r.id) }}
        title={`Send ${ksh(total)}?`}
        note={`${chosen.length} ${chosen.length === 1 ? 'payout goes' : 'payouts go'} out by M-Pesa now. This can’t be called back.`}
        yes="Send now"
      />
    </>
  );
}

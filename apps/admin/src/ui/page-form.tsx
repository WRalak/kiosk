'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { run } from '@/lib/actions';
import type { ActionName } from '@/lib/actions-list';
import { isShown, toBody, type FieldSpec, type Values } from '@/lib/fields';
import { outcome } from '@/lib/outcome';
import { Input } from './act';
import { toast } from './toast';

const start = (f: FieldSpec): Values[string] =>
  f.type === 'checkbox'
    ? Boolean(f.value)
    : f.type === 'many'
      ? ((f.value as string[] | undefined) ?? [])
      : String(f.value ?? f.options?.[0]?.[0] ?? '');

/** The same fields as a dialog, on a page of their own. */
export function PageForm({
  action,
  id,
  fields,
  label,
  done,
  goTo,
  note,
}: {
  action: ActionName;
  id?: string;
  fields: FieldSpec[];
  label: string;
  done: string;
  goTo: string;
  note?: ReactNode;
}) {
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(fields.map((f) => [f.name, start(f)])),
  );
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState('');
  const [busy, begin] = useTransition();
  const router = useRouter();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { body, missing } = toBody(fields, values);
    setErrors(Object.fromEntries(missing.map((m) => [m, ['Fill this in']])));
    if (missing.length) return setMessage('Fill in every field.');
    begin(async () => {
      const answer = await run(action, id, body);
      if (!answer.ok) {
        setErrors(answer.fields ?? {});
        return setMessage(answer.message);
      }
      toast(outcome(answer.data, done));
      router.push(goTo);
      router.refresh();
    });
  };
  return (
    <form onSubmit={submit} className="card space-y-4">
      {note && <p className="text-muted">{note}</p>}
      {fields
        .filter((f) => isShown(f, values))
        .map((f) => (
          <Input
            key={f.name}
            spec={f}
            value={values[f.name]!}
            onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))}
            error={errors[f.name]?.[0]}
          />
        ))}
      {message && (
        <p role="alert" className="font-semibold text-red-dark">
          {message}
        </p>
      )}
      <button className="btn btn-navy" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </form>
  );
}

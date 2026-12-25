'use client';

import type { RoleChoice } from '@kiosk/validation';
import { COUNTRIES, COUNTRY_CODES, type CountryCode } from '@kiosk/shared-types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { toBody, type FieldSpec, type Values } from '@/lib/fields';
import { outcome } from '@/lib/outcome';
import { Input, Result } from './act';
import { toast } from './toast';

const WAYS = [
  [
    'invite',
    'Invite them',
    'They open a link, choose their own password and set up their authenticator. The link works once, for 72 hours.',
  ],
  [
    'staff',
    'Make the account now',
    'You get a first password to pass on. It works for 24 hours, until they set up their authenticator.',
  ],
] as const;

export function NewPerson({
  roles,
  countries,
  email,
}: {
  roles: RoleChoice[];
  countries: CountryCode[];
  /** KIOSK can send the link itself. */
  email: boolean;
}) {
  const fields: FieldSpec[] = [
    { name: 'name', label: 'Full name', max: 80 },
    { name: 'email', label: 'Work email', max: 254 },
    { name: 'phone', label: 'Phone', empty: 'omit', max: 20, note: 'You can leave this out.' },
    { name: 'role', label: 'Role', type: 'select', options: roles.map((r) => [r.role, r.name]) },
    ...(COUNTRY_CODES.length > 1 && countries.length > 1
      ? [
          {
            name: 'countries',
            label: 'Countries they work in',
            type: 'many' as const,
            options: countries.map((c): [string, string] => [c, COUNTRIES[c].name]),
          },
        ]
      : []),
  ];
  const first =
    roles.find((r) => r.role === 'support') ?? roles.find((r) => r.role !== 'super_admin') ?? roles[0];
  const [values, setValues] = useState<Values>({
    name: '',
    email: '',
    phone: '',
    role: first?.role ?? '',
    countries: countries.slice(0, 1),
  });
  const [way, setWay] = useState<'invite' | 'staff'>('invite');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState('');
  const [made, setMade] = useState<unknown>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const role = roles.find((r) => r.role === values.role);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { body, missing } = toBody(fields, values);
    setErrors(Object.fromEntries(missing.map((m) => [m, ['Fill this in']])));
    if (missing.length) return setMessage('Fill in every field.');
    start(async () => {
      const answer = await run(`${way}.add`, undefined, body);
      if (!answer.ok) {
        setErrors(answer.fields ?? {});
        return setMessage(answer.message);
      }
      setMessage('');
      if ((answer.data as { waiting?: string }).waiting) {
        toast(outcome(answer.data));
        return router.push('/requests');
      }
      setMade(answer.data);
    });
  };
  if (made)
    return (
      <section className="card max-w-xl" aria-label="Done">
        <h2 className="mb-3">{way === 'invite' ? 'The invitation is ready' : 'The account is ready'}</h2>
        <Result data={made} />
        <div className="mt-5 flex flex-wrap gap-2">
          <Link className="btn btn-navy" href={way === 'invite' ? '/team/invitations' : '/team/people'}>
            Done
          </Link>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMade(null);
              setValues((old) => ({ ...old, name: '', email: '', phone: '' }));
            }}
          >
            Add someone else
          </button>
        </div>
      </section>
    );
  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4">
      {fields.map((f) => (
        <Input
          key={f.name}
          spec={
            f.name === 'role'
              ? { ...f, note: role?.note || 'What it can do is on Roles and permissions.' }
              : f
          }
          value={values[f.name]!}
          onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))}
          error={errors[f.name]?.[0]}
        />
      ))}
      <fieldset>
        <legend className="label">How they join</legend>
        <div className="space-y-2">
          {WAYS.map(([key, label, note]) => (
            <label key={key} className="flex items-start gap-2.5 rounded-xl border border-line p-3">
              <input
                type="radio"
                name="way"
                className="mt-0.5 size-4.5 accent-navy-mid"
                checked={way === key}
                onChange={() => setWay(key)}
              />
              <span>
                <span className="font-semibold">{label}</span>
                <span className="block text-xs text-muted">
                  {note}
                  {key === 'invite' &&
                    (email
                      ? ' KIOSK emails it.'
                      : ' KIOSK can’t send email yet, so you’ll see the link here and pass it on.')}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {values.role === 'super_admin' && (
        <p className="rounded-lg bg-orange-tint p-3 font-semibold">
          A Super Admin can do everything, including managing you. Once there are two, a new one needs the
          other’s approval.
        </p>
      )}
      {message && (
        <p role="alert" className="font-semibold text-red-dark">
          {message}
        </p>
      )}
      <button className="btn btn-navy" disabled={busy || !role}>
        {busy ? 'Working…' : way === 'invite' ? 'Invite' : 'Make the account'}
      </button>
    </form>
  );
}

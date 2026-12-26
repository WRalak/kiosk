'use client';

import type { AUDIENCES } from '@kiosk/shared-types';
import { MESSAGE_KINDS, type Category, type Language } from '@kiosk/shared-types';
import type { adminMessages } from '@kiosk/validation';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { run } from '@/lib/actions';
import { mainCategories, words } from '@/lib/format';
import { useZones } from './country';
import { toast } from './toast';

type Data = z.output<typeof adminMessages>;
type Kind = (typeof MESSAGE_KINDS)[number];
type Text = { title: string; body: string };
const ABOUT: Record<Kind, string> = {
  promotion: 'Only to people who agreed to offers, and never more often than the limit.',
  announcement: 'News about KIOSK. Waits for the morning if it’s late.',
  service: 'Something that affects how they use KIOSK.',
  outage: 'Something is broken now. The only kind sent at night.',
};
const ACTIVITY = [
  ['any', 'Everyone'],
  ['new', 'New in the last 30 days'],
  ['active', 'Active in the last 30 days'],
  ['quiet', 'Quiet for 30 days'],
] as const;
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** Writes a draft. Nobody gets anything until the next page has shown how many people it reaches. */
export function Composer({ languages, templates }: Pick<Data, 'languages' | 'templates'>) {
  const zones = useZones();
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('announcement');
  const [to, setTo] = useState<(typeof AUDIENCES)[number]>('customer');
  const [activity, setActivity] = useState<(typeof ACTIVITY)[number][0]>('any');
  const [estates, setEstates] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [sms, setSms] = useState(false);
  const [texts, setTexts] = useState<Partial<Record<Language, Text>>>({});
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, start] = useTransition();
  const filled = Object.fromEntries(
    Object.entries(texts).filter(([, x]) => x && (x.title.trim() || x.body.trim())),
  );
  const set = (code: Language, part: Partial<Text>) =>
    setTexts((all) => ({ ...all, [code]: { title: '', body: '', ...all[code], ...part } }));
  const send = (action: string, body: unknown, then: (id: string) => void) =>
    start(async () => {
      const answer = await run(action, undefined, body);
      if (!answer.ok) return setErrors([answer.message, ...Object.values(answer.fields ?? {}).flat()]);
      setErrors([]);
      then((answer.data as { id: string }).id);
    });
  const save = (e: FormEvent) => {
    e.preventDefault();
    send(
      'message.write',
      { kind, audience: { to, estates, categories, activity }, texts: filled, sms },
      (id) => router.push(`/messages/${id}`),
    );
  };
  const boxes = 'flex flex-wrap gap-x-4 gap-y-2';
  return (
    <form onSubmit={save} className="card space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="kind">
            Kind
          </label>
          <select id="kind" className="field" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {MESSAGE_KINDS.map((k) => (
              <option key={k} value={k}>
                {words(k)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">{ABOUT[kind]}</p>
        </div>
        <div>
          <label className="label" htmlFor="to">
            To
          </label>
          <select id="to" className="field" value={to} onChange={(e) => setTo(e.target.value as typeof to)}>
            <option value="customer">Customers</option>
            <option value="business">Businesses</option>
            <option value="rider">Riders</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="activity">
            Who among them
          </label>
          <select
            id="activity"
            className="field"
            value={activity}
            onChange={(e) => setActivity(e.target.value as typeof activity)}
          >
            {ACTIVITY.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="label">Neighbourhoods (none ticked means all)</legend>
        <div className={boxes}>
          {zones.map((z) => (
            <label key={z.estate} className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4 accent-navy-mid"
                checked={estates.includes(z.estate)}
                onChange={() => setEstates(flip(estates, z.estate))}
              />
              {z.estate}
            </label>
          ))}
        </div>
      </fieldset>
      {to === 'business' && (
        <fieldset>
          <legend className="label">Categories (none ticked means all)</legend>
          <div className={boxes}>
            {mainCategories().map((c) => (
              <label key={c.key} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="size-4 accent-navy-mid"
                  checked={categories.includes(c.key)}
                  onChange={() => setCategories(flip(categories, c.key))}
                />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {templates.length > 0 && (
        <div className="max-w-sm">
          <label className="label" htmlFor="template">
            Start from a template
          </label>
          <select
            id="template"
            className="field"
            defaultValue=""
            onChange={(e) => {
              const found = templates.find((t) => t.id === e.target.value);
              if (!found) return;
              setTexts(found.texts);
              setKind(found.kind);
            }}
          >
            <option value="">Choose one</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {languages.map(({ code, name: language }) => (
          <fieldset key={code} className="rounded-xl border border-line p-4">
            <legend className="px-1 font-bold">{language}</legend>
            <label className="label" htmlFor={`title-${code}`}>
              Title
            </label>
            <input
              id={`title-${code}`}
              className="field"
              maxLength={60}
              value={texts[code]?.title ?? ''}
              onChange={(e) => set(code, { title: e.target.value })}
            />
            <label className="label mt-3" htmlFor={`body-${code}`}>
              Message
            </label>
            <textarea
              id={`body-${code}`}
              className="field"
              maxLength={160}
              value={texts[code]?.body ?? ''}
              onChange={(e) => set(code, { body: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted">{`${texts[code]?.body.length ?? 0} of 160`}</p>
          </fieldset>
        ))}
      </div>
      <p className="text-[13px] text-muted">
        People get their own language, or English when it’s missing. Have a fluent speaker read each
        translation.
      </p>
      <label className="flex items-center gap-2.5 font-semibold">
        <input
          type="checkbox"
          className="size-4.5 accent-navy-mid"
          checked={sms}
          onChange={(e) => setSms(e.target.checked)}
        />
        <span>
          Also by SMS to people without notifications
          <span className="block text-xs font-normal text-muted">Each SMS costs money.</span>
        </span>
      </label>
      {errors.length > 0 && (
        <ul role="alert" className="font-semibold text-red-dark">
          {errors.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <button className="btn btn-navy" disabled={busy}>
          {busy ? 'Working…' : 'See who gets it'}
        </button>
        <div className="ml-auto flex items-end gap-2">
          <div>
            <label className="label" htmlFor="name">
              Keep the words as a template
            </label>
            <input
              id="name"
              className="field"
              placeholder="Template name"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              if (name.trim().length < 3) return toast('Name the template first.');
              send('template.save', { name, kind, texts: filled }, () => {
                setName('');
                toast('Template saved');
                router.refresh();
              });
            }}
          >
            Save template
          </button>
        </div>
      </div>
    </form>
  );
}

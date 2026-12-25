'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { invitationFor, openWith, resetFor, type Key } from '@/lib/actions';
import { when } from '@/lib/format';
import { CodeField, FirstSignIn } from './scan';

type About = { email: string; text: string; code: boolean };
type Done = { email: string; scan: Key | null };

/** Opens an invitation or a password link: choose a password, scan a key if there is a new one, and sign in. */
export function LinkForm({ page, asksCode }: { page: 'join' | 'reset'; asksCode: boolean }) {
  const token = useRef<string>(undefined);
  const [about, setAbout] = useState<About | null>(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    // React runs this twice while developing, and by then the address is clean.
    token.current ??= window.location.hash.slice(1);
    // Out of the address bar and the history at once: whoever has the link has the account.
    window.history.replaceState(null, '', window.location.pathname);
    let gone = false;
    const look = async (): Promise<About | string> => {
      if (page === 'join') {
        const a = await invitationFor(token.current!);
        return a.ok
          ? {
              email: a.data.email,
              code: false,
              text: `${a.data.invitedBy} has invited you, ${a.data.name}, to KIOSK as ${a.data.roleName}. This link works until ${when(a.data.expiresAt)}.`,
            }
          : a.message;
      }
      const a = await resetFor(token.current!);
      return a.ok
        ? { email: a.data.email, code: a.data.code, text: 'Choose a new password. It replaces the old one.' }
        : a.message;
    };
    void look().then((found) => {
      if (gone) return;
      if (typeof found === 'string') setError(found);
      else setAbout(found);
    });
    return () => {
      gone = true;
    };
  }, [page]);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password.length < 12) return setError('Use at least 12 characters.');
    if (password !== again) return setError('The two passwords aren’t the same.');
    const code = new FormData(e.currentTarget).get('code');
    start(async () => {
      const answer = await openWith(page, token.current!, password, code ? String(code) : undefined);
      if (!answer.ok) return setError(answer.message);
      setError('');
      setDone(answer);
    });
  };
  const problem = error && (
    <p role="alert" className="font-semibold text-red-dark">
      {error}
    </p>
  );
  if (done?.scan)
    return <FirstSignIn email={done.email} password={password} scan={done.scan} asksCode={asksCode} />;
  if (done)
    return (
      <div className="space-y-4">
        <p role="status">Your password is changed, and every browser that was signed in is signed out.</p>
        <Link className="btn btn-navy w-full" href="/sign-in">
          Sign in
        </Link>
      </div>
    );
  if (!about)
    return (
      <div className="space-y-4">
        {problem || <p role="status">Checking your link…</p>}
        {error && (
          <Link className="btn w-full" href="/sign-in">
            Go to sign-in
          </Link>
        )}
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-4">
      <p>{about.text}</p>
      <div>
        <label className="label" htmlFor="email">
          Work email
        </label>
        <input id="email" className="field" value={about.email} autoComplete="username" readOnly />
      </div>
      {(
        [
          ['password', 'New password', password, setPassword],
          ['again', 'The same password again', again, setAgain],
        ] as const
      ).map(([id, label, value, set]) => (
        <div key={id}>
          <label className="label" htmlFor={id}>
            {label}
          </label>
          <input
            id={id}
            type="password"
            className="field"
            required
            minLength={12}
            maxLength={200}
            autoComplete="new-password"
            value={value}
            onChange={(e) => set(e.target.value)}
          />
        </div>
      ))}
      <p className="text-xs text-muted">At least 12 characters. A few words together are easy to remember.</p>
      {about.code && <CodeField />}
      {problem}
      <button className="btn btn-navy w-full" disabled={busy}>
        {busy ? 'Saving…' : page === 'join' ? 'Next: set up your authenticator' : 'Change password'}
      </button>
    </form>
  );
}

'use client';

import { useState, useTransition } from 'react';
import { forgotten } from '@/lib/actions';

export function ForgotForm() {
  const [email, setEmail] = useState('');
  const [answer, setAnswer] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, start] = useTransition();
  const ask = () =>
    start(async () => {
      const a = await forgotten(email);
      setAnswer(
        a.ok
          ? {
              ok: true,
              message:
                'If that address belongs to staff, a link is on its way. It works once, for an hour. You’ll need your authenticator too.',
            }
          : a,
      );
    });
  if (answer?.ok) return <p role="status">{answer.message}</p>;
  return (
    <form action={ask} className="space-y-4">
      <div>
        <label className="label" htmlFor="email">
          Work email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="username"
          className="field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      {answer && (
        <p role="alert" className="font-semibold text-red-dark">
          {answer.message}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy}>
        {busy ? 'Sending…' : 'Email me a link'}
      </button>
    </form>
  );
}

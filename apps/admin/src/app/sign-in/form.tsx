'use client';

import { useActionState } from 'react';
import { signIn } from '@/lib/actions';

export function SignInForm() {
  const [error, action, busy] = useActionState(signIn, null);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="email">
          Work email
        </label>
        <input id="email" name="email" type="email" required autoComplete="username" className="field" />
      </div>
      <div>
        <label className="label" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          className="field"
        />
      </div>
      <div>
        <label className="label" htmlFor="code">
          Authenticator code
        </label>
        <input
          id="code"
          name="code"
          required
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          title="6 digits"
          autoComplete="one-time-code"
          className="field tracking-[0.3em]"
        />
      </div>
      {error && (
        <p role="alert" className="font-semibold text-red">
          {error}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

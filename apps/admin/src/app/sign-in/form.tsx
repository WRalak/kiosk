'use client';

import { useActionState, useState, useTransition } from 'react';
import Link from 'next/link';
import { setUp, signIn, type Key } from '@/lib/actions';
import { CodeField, Scan } from '@/ui/scan';

export function SignInForm({ asksCode, email: mail }: { asksCode: boolean; email: boolean }) {
  const [error, action, busy] = useActionState(signIn, null);
  const [first, setFirst] = useState(false);
  const [ready, setReady] = useState<Key | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, ask] = useTransition();
  // Kept here because React empties a form once it has been sent.
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signingIn = !first || ready !== null;
  const show = () =>
    ask(async () => {
      const answer = await setUp(email, password);
      if ('error' in answer) return setProblem(answer.error);
      setProblem(null);
      setReady(answer);
    });
  const message = signingIn ? error : problem;
  return (
    <form action={signingIn ? action : show} className="space-y-4">
      {first && !ready && (
        <p className="text-sm text-muted">
          Use the password you were given. Next you’ll scan a code with an authenticator app, such as Google
          Authenticator.
        </p>
      )}
      <div hidden={ready !== null}>
        <label className="label" htmlFor="email">
          Work email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="username"
          className="field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div hidden={ready !== null}>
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
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {ready && <Scan ready={ready} />}
      {signingIn && asksCode && <CodeField key={ready ? 'new' : 'usual'} focus={ready !== null} />}
      {message && (
        <p role="alert" className="font-semibold text-red-dark">
          {message}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy || asking}>
        {busy || asking ? 'Checking…' : signingIn ? 'Sign in' : 'Show the code to scan'}
      </button>
      {mail && !first && (
        <Link href="/forgot" className="link block text-center text-sm">
          Forgot your password?
        </Link>
      )}
      {asksCode && (
        <button
          type="button"
          className="link w-full text-center text-sm"
          onClick={() => {
            setFirst(!first);
            setReady(null);
            setProblem(null);
          }}
        >
          {first ? 'Back to sign-in' : 'First time here? Set up your authenticator'}
        </button>
      )}
    </form>
  );
}

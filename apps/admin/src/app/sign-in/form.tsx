'use client';

import { useActionState, useState, useTransition } from 'react';
import { ShieldCheck } from 'lucide-react';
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
  /** The code is asked for on its own page. Nothing is checked before it: that would say which passwords are right. */
  const [verify, setVerify] = useState(false);
  const signingIn = !first || ready !== null;
  const show = () =>
    ask(async () => {
      const answer = await setUp(email, password);
      if ('error' in answer) return setProblem(answer.error);
      setProblem(null);
      setReady(answer);
    });
  const usual = !first && asksCode;
  const message = usual ? verify && error : signingIn ? error : problem;
  return (
    <form action={usual && !verify ? () => setVerify(true) : signingIn ? action : show} className="space-y-4">
      {usual && (
        <ol className="flex gap-2 text-xs font-semibold" aria-label="Steps">
          {['Password', 'Code'].map((step, i) => (
            <li
              key={step}
              aria-current={Number(verify) === i ? 'step' : undefined}
              className={`flex-1 border-t-4 pt-2 ${i <= Number(verify) ? 'border-navy-mid' : 'border-line text-muted'}`}
            >
              {i + 1}. {step}
            </li>
          ))}
        </ol>
      )}
      {usual && verify && (
        <div className="flex gap-3 rounded-xl bg-navy-tint p-4">
          <ShieldCheck size={24} className="shrink-0 text-navy-mid" aria-hidden />
          <p>
            <b className="block">Check that it’s you</b>
            Open your authenticator app and type the 6 digits for KIOSK, {email}.
          </p>
        </div>
      )}
      {first && !ready && (
        <p className="text-sm text-muted">
          Use the password you were given. Next you’ll scan a code with an authenticator app, such as Google
          Authenticator.
        </p>
      )}
      <div hidden={ready !== null || (usual && verify)}>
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
      <div hidden={ready !== null || (usual && verify)}>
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
      {(ready || (usual && verify)) && asksCode && <CodeField key={ready ? 'new' : 'usual'} focus />}
      {message && (
        <p role="alert" className="font-semibold text-red-dark">
          {message}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy || asking}>
        {busy || asking
          ? 'Checking…'
          : usual && !verify
            ? 'Continue'
            : signingIn
              ? 'Sign in'
              : 'Show the code to scan'}
      </button>
      {usual && verify && (
        <button type="button" className="link w-full text-center text-sm" onClick={() => setVerify(false)}>
          Change the email or password
        </button>
      )}
      {mail && !first && (
        <Link href="/forgot" className="link block text-center text-sm">
          Forgot your password?
        </Link>
      )}
      {asksCode && !verify && (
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

'use client';

import { useActionState, useState, useTransition } from 'react';
import { setUp, signIn, type SetUp } from '@/lib/actions';

type Ready = Extract<SetUp, { key: string }>;

export function SignInForm({ asksCode }: { asksCode: boolean }) {
  const [error, action, busy] = useActionState(signIn, null);
  const [first, setFirst] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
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
      {signingIn && asksCode && (
        <div>
          <label className="label" htmlFor="code">
            Authenticator code
          </label>
          <input
            id="code"
            name="code"
            required
            autoFocus={ready !== null}
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            title="6 digits"
            autoComplete="one-time-code"
            className="field tracking-[0.3em]"
          />
        </div>
      )}
      {message && (
        <p role="alert" className="font-semibold text-red">
          {message}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy || asking}>
        {busy || asking ? 'Checking…' : signingIn ? 'Sign in' : 'Show the code to scan'}
      </button>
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

function Scan({ ready: { code, key } }: { ready: Ready }) {
  const path = code.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return (
    <div>
      <p className="font-semibold">Scan this with your authenticator app</p>
      <p className="mt-1 text-sm text-muted">
        Tap +, then “Scan a QR code”. Then type the 6 digits it shows.
      </p>
      <svg
        role="img"
        aria-label="Code to scan. The same key is written below."
        viewBox={`0 0 ${code.length} ${code.length}`}
        shapeRendering="crispEdges"
        className="mx-auto my-3 w-56 bg-white"
      >
        <path d={path} fill="#000" />
      </svg>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Can’t scan it?</summary>
        <p className="mt-1 text-muted">Choose “Enter a setup key” and type this:</p>
        <p className="mt-1 font-mono font-semibold break-all select-all">{key.match(/.{1,4}/g)?.join(' ')}</p>
      </details>
      <p className="mt-2 text-xs text-muted">Don’t share it. It isn’t shown again once you’ve signed in.</p>
    </div>
  );
}

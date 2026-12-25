'use client';

import { useActionState } from 'react';
import { signIn, type Key } from '@/lib/actions';

export const CodeField = ({ focus = false }: { focus?: boolean }) => (
  <div>
    <label className="label" htmlFor="code">
      Authenticator code
    </label>
    <input
      id="code"
      name="code"
      required
      autoFocus={focus}
      inputMode="numeric"
      pattern="\d{6}"
      maxLength={6}
      title="6 digits"
      autoComplete="one-time-code"
      className="field h-14 text-center text-2xl font-bold tracking-[0.4em]"
    />
  </div>
);

/** The first sign-in with a new key: scan it, type what it shows, and in. */
export function FirstSignIn({
  email,
  password,
  scan,
  asksCode,
}: {
  email: string;
  password: string;
  scan: Key;
  asksCode: boolean;
}) {
  const [error, action, busy] = useActionState(signIn, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="password" value={password} />
      <Scan ready={scan} />
      {asksCode && <CodeField focus />}
      {error && (
        <p role="alert" className="font-semibold text-red-dark">
          {error}
        </p>
      )}
      <button className="btn btn-navy w-full" disabled={busy}>
        {busy ? 'Checking…' : 'Sign in'}
      </button>
    </form>
  );
}

export function Scan({ ready: { code, key } }: { ready: Key }) {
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

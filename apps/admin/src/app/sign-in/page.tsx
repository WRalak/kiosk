import type { Metadata } from 'next';
import { SignInForm } from './form';

export const metadata: Metadata = { title: 'Staff sign-in', robots: { index: false, follow: false } };

export default function SignIn() {
  return (
    <main className="flex min-h-[calc(100vh-2rem)] items-center justify-center bg-navy p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-7">
        <div className="mb-6 flex items-center gap-3">
          <span
            aria-hidden
            className="flex size-11 items-center justify-center rounded-xl bg-yellow font-head text-xl font-extrabold"
          >
            K
          </span>
          <div>
            <p className="font-head text-lg font-extrabold">KIOSK Admin</p>
            <h1 className="font-sans text-sm font-normal text-muted">Staff sign-in</h1>
          </div>
        </div>
        <SignInForm />
        <p className="mt-5 text-xs text-muted">
          Staff only. 5 wrong attempts lock the account for 15 minutes. Every sign-in is recorded.
        </p>
      </div>
    </main>
  );
}

import { adminWays } from '@kiosk/validation';
import type { Metadata } from 'next';
import { call } from '@/lib/api';
import { Logo } from '@/ui/logo';
import { SignInForm } from './form';

export const metadata: Metadata = { title: 'Staff sign-in', robots: { index: false, follow: false } };

export default async function SignIn() {
  // If the API can't say, ask for the code: it decides anyway.
  const { code } = await call('GET', '/v1/admin/auth/ways', adminWays, undefined, null).catch(() => ({
    code: true,
  }));
  return (
    <main className="flex min-h-[calc(100vh-2rem)] items-center justify-center bg-navy p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-7">
        <div className="mb-6">
          <Logo height={44} />
          <h1 className="mt-3 font-sans text-sm font-normal text-muted">Admin · Staff sign-in</h1>
        </div>
        <SignInForm asksCode={code} />
        {!code && (
          <p className="mt-5 rounded-lg bg-orange-tint p-3 text-xs font-semibold">
            The authenticator code is off on this computer. A real server always asks for it.
          </p>
        )}
        <p className="mt-5 text-xs text-muted">
          Staff only. 5 wrong attempts lock the account for 15 minutes. Every sign-in is recorded.
        </p>
      </div>
    </main>
  );
}

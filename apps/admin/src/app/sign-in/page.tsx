import type { Metadata } from 'next';
import { Door, ways } from '@/ui/door';
import { SignInForm } from './form';

export const metadata: Metadata = { title: 'Staff sign-in', robots: { index: false, follow: false } };

export default async function SignIn() {
  const { code, email } = await ways();
  return (
    <Door title="Staff sign-in">
      <SignInForm asksCode={code} email={email} />
      {!code && (
        <p className="mt-5 rounded-lg bg-orange-tint p-3 text-xs font-semibold">
          The authenticator code is off on this computer. A real server always asks for it.
        </p>
      )}
      <p className="mt-5 text-xs text-muted">
        Staff only. 5 wrong attempts lock the account for 15 minutes. Every sign-in is recorded.
      </p>
    </Door>
  );
}

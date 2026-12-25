import type { Metadata } from 'next';
import Link from 'next/link';
import { Door, ways } from '@/ui/door';
import { ForgotForm } from './form';

export const metadata: Metadata = { title: 'Forgot password', robots: { index: false, follow: false } };

export default async function Forgot() {
  const { email } = await ways();
  return (
    <Door title="Forgot password">
      {email ? (
        <ForgotForm />
      ) : (
        <p>KIOSK can’t send email yet. Ask a Super Admin for a link to choose a new password.</p>
      )}
      <Link href="/sign-in" className="link mt-5 block text-center text-sm">
        Back to sign-in
      </Link>
    </Door>
  );
}

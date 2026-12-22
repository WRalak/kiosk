import { Lock } from 'lucide-react';
import Link from 'next/link';
import { whoAmI } from '@/lib/api';
import { roleLabel } from '@/lib/format';

export default async function Forbidden() {
  const me = await whoAmI();
  return (
    <div className="card mx-auto mt-16 max-w-lg text-center">
      <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-red-tint text-red">
        <Lock aria-hidden />
      </span>
      <h1>Your role can’t open this</h1>
      <p className="mt-2 mb-6 text-muted">
        You’re signed in as <strong>{roleLabel(me.role)}</strong>, which doesn’t include this section. A Super
        Admin can change your role. This attempt was recorded in the audit log.
      </p>
      <Link className="btn btn-navy" href="/">
        Back to overview
      </Link>
    </div>
  );
}

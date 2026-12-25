'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** In place of a part of a page that didn't load. */
export function Again({ what, why }: { what: string; why: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <section role="alert" className="card border-red bg-red-tint">
      <h2 className="text-base">{what} didn’t load</h2>
      <p className="mt-1 mb-3 text-[13px]">{why}</p>
      <button className="btn btn-small" disabled={busy} onClick={() => start(() => router.refresh())}>
        {busy ? 'Trying…' : 'Try again'}
      </button>
    </section>
  );
}

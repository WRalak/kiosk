'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { reachable } from '@/lib/actions';

/** Asks the server again every so often, while the page is being looked at. */
export function Refresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden || document.querySelector('dialog[open]')) return;
      void reachable()
        .catch(() => false)
        .then((there) => there && router.refresh());
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}

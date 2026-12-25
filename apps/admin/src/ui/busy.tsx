'use client';

import { useLinkStatus } from 'next/link';

/** Inside a link: a small ring while its page is on the way. */
export function Busy() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span
      role="status"
      aria-label="Loading"
      className="ml-1.5 inline-block size-3 animate-spin rounded-full border-2 border-current border-t-transparent align-[-1px]"
    />
  ) : null;
}

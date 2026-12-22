'use client';

import { useSyncExternalStore } from 'react';

let current: { text: string; id: number } | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((l) => l());
export function toast(text: string) {
  const mine = (current = { text, id: Date.now() });
  publish();
  setTimeout(() => {
    if (current !== mine) return;
    current = null;
    publish();
  }, 5000);
}
export function Toasts() {
  const now = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center"
    >
      {now && (
        <p key={now.id} className="rounded-xl bg-ink px-5 py-3 font-semibold text-white shadow-lg">
          {now.text}
        </p>
      )}
    </div>
  );
}

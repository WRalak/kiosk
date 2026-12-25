'use client';

import { Chip } from './parts';
import { useLive } from './live-link';

const SAYS = {
  live: ['Live', 'green'],
  polling: ['Reconnecting · checking every 10 s', 'orange'],
  stale: ['Not up to date · KIOSK can’t be reached', 'red'],
} as const;
export const LiveChip = ({ state, simulated }: { state: keyof typeof SAYS; simulated?: boolean }) => (
  <span role="status">
    <Chip tone={SAYS[state][1]}>
      {SAYS[state][0]}
      {simulated && state === 'live' && ' · simulated'}
    </Chip>
  </span>
);
/** Keeps the page it is on current, and says whether it is. */
export const Updates = () => <LiveChip state={useLive()} />;

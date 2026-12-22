import * as Location from 'expo-location';
import { useEffect } from 'react';
import { openRiderLine } from '@/lib/live';
import { useRider } from '@/lib/work';
import { useSharing } from '@/stores/sharing';

const EVERY = 5_000;

/**
 * Sends the rider's position every five seconds while they are online and the app is open. Going offline,
 * leaving the rider role or closing the app ends it. Nothing runs in the background.
 */
export function Beacon() {
  const { on, set } = useSharing();
  const status = useRider().data?.status;
  const online = status === 'online' || status === 'on_delivery';

  // Someone already online when the app opens again keeps sharing only if the phone still allows it.
  useEffect(() => {
    if (!online) return;
    void Location.getForegroundPermissionsAsync().then(({ granted }) => granted && set(true));
  }, [online, set]);

  useEffect(() => {
    if (!on || !online) return;
    const line = openRiderLine();
    let latest: { lng: number; lat: number } | null = null;
    let stopped = false;
    let watch: Location.LocationSubscription | undefined;
    const send = () => latest && line.send(latest);
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: EVERY, distanceInterval: 0 },
      ({ coords }) => {
        const first = !latest;
        latest = { lng: coords.longitude, lat: coords.latitude };
        if (first) send();
      },
    ).then(
      (w) => (stopped ? w.remove() : (watch = w)),
      () => set(false),
    );
    // A rider waiting at a gate doesn't move, but the customer should still see them as live.
    const timer = setInterval(send, EVERY);
    return () => {
      stopped = true;
      clearInterval(timer);
      watch?.remove();
      line.close();
    };
  }, [on, online, set]);
  return null;
}

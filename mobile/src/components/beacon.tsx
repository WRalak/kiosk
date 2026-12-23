import * as Location from 'expo-location';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { openRiderLine } from '@/lib/live';
import { useRider } from '@/lib/work';
import { useSession } from '@/stores/session';
import { useSharing } from '@/stores/sharing';

/** On a delivery someone is watching the map. Before one, knowing the neighbourhood is enough and saves battery. */
const PACE = {
  on_delivery: { every: 5_000, accuracy: Location.Accuracy.High, metres: 0 },
  online: { every: 30_000, accuracy: Location.Accuracy.Balanced, metres: 50 },
} as const;

/**
 * Sends the rider's position while they are online, agreed to share it and have the app open. Going offline,
 * leaving the rider role or closing the app ends it. Nothing runs in the background.
 */
export function Beacon() {
  const { on, set, setStuck } = useSharing();
  const who = useSession((s) => s.me?.id);
  const status = useRider().data?.status;
  const pace = status === 'online' || status === 'on_delivery' ? status : null;

  // Location can be switched off in the phone's settings at any time.
  useEffect(() => {
    if (!on) return;
    const check = () =>
      void Location.getForegroundPermissionsAsync().then(({ granted }) => granted || set(false));
    check();
    const watch = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => watch.remove();
  }, [on, set]);

  useEffect(() => {
    if (!on || !pace || !who) return;
    const { every, accuracy, metres } = PACE[pace];
    const line = openRiderLine(who);
    let latest: { lng: number; lat: number } | null = null;
    let missed = 0;
    let stopped = false;
    let watch: Location.LocationSubscription | undefined;
    const send = () => {
      missed = latest && line.send(latest) ? 0 : missed + 1;
      setStuck(missed > 1);
    };
    Location.watchPositionAsync({ accuracy, timeInterval: every, distanceInterval: metres }, ({ coords }) => {
      const first = !latest;
      latest = { lng: coords.longitude, lat: coords.latitude };
      if (first) send();
    }).then(
      (w) => (stopped ? w.remove() : (watch = w)),
      () => set(false),
    );
    // A rider waiting at a gate doesn't move, but the customer should still see them as live.
    const timer = setInterval(send, every);
    return () => {
      stopped = true;
      clearInterval(timer);
      watch?.remove();
      line.close();
    };
  }, [on, pace, set, setStuck, who]);
  return null;
}

import { appStartBody, okResponse } from '@kiosk/validation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import { api, wire } from '.';
import { APP } from './config';

const KEY = 'kiosk.run';
interface Run {
  /** The app was on screen when this was written. */
  open: boolean;
  requests: number;
  failures: number;
}
type Timing = Performance & { rnStartupTiming?: { startTime?: number | null } };

const note = (open: boolean) =>
  AsyncStorage.setItem(KEY, JSON.stringify({ open, ...wire } satisfies Run)).catch(() => {});

/**
 * Called once, when the first screen shows. A note is left while the app is on screen and changed when it is put
 * away. Finding it unchanged at the next start means the app closed in someone's hands, which also catches
 * crashes that JavaScript never sees.
 */
export async function watchHealth(): Promise<void> {
  if (__DEV__ || Platform.OS === 'web') return;
  const timing = performance as Timing;
  // Two frames later, the screen that was just built has been drawn.
  await new Promise<void>((shown) => requestAnimationFrame(() => requestAnimationFrame(() => shown())));
  const from = timing.rnStartupTiming?.startTime;
  const startMs = typeof from === 'number' ? Math.round(timing.now() - from) : null;
  const last = await AsyncStorage.getItem(KEY)
    .then((saved) => JSON.parse(saved ?? 'null') as Run | null)
    .catch(() => null);
  void note(true);
  AppState.addEventListener('change', (state) => {
    if (state !== 'inactive') void note(state === 'active');
  });
  const body = appStartBody.safeParse({
    app: APP,
    platform: Platform.OS,
    version: Constants.expoConfig?.version ?? 'unknown',
    startMs,
    broke: last?.open ?? false,
    requests: last?.requests ?? 0,
    failures: last?.failures ?? 0,
  });
  if (body.success) void api('POST', '/v1/app-starts', okResponse, body.data).catch(() => {});
}

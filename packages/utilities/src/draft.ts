import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const PREFIX = 'kiosk.draft.';

/**
 * Keeps a half-finished form when the app closes. `saved` is what was found on opening: undefined while
 * looking, null if there was nothing.
 */
export function useDraft<T>(name: string, value: T, dirty: boolean) {
  const key = PREFIX + name;
  const [saved, setSaved] = useState<T | null | undefined>();
  const [done, setDone] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(key).then(
      (text) => setSaved(readDraft<T>(text)),
      () => setSaved(null),
    );
  }, [key]);
  const text = JSON.stringify(value);
  useEffect(() => {
    if (!dirty || done || saved === undefined) return;
    const timer = setTimeout(() => void AsyncStorage.setItem(key, text).catch(() => {}), 500);
    return () => clearTimeout(timer);
  }, [dirty, done, key, saved, text]);
  return {
    saved,
    forget: () => {
      setDone(true);
      void AsyncStorage.removeItem(key).catch(() => {});
    },
  };
}
export function readDraft<T>(text: string | null): T | null {
  try {
    return JSON.parse(text ?? 'null') as T | null;
  } catch {
    return null;
  }
}

/** On signing out: they belong to the shop, not to the phone. */
export async function forgetDrafts(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys().catch(() => [])).filter((k) => k.startsWith(PREFIX));
  await Promise.all(keys.map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}

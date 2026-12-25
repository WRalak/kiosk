import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  dehydrate,
  hydrate,
  type DehydratedState,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import Constants from 'expo-constants';
import { APP } from './config';

const KEY = 'kiosk.saved';
const DAY = 86_400_000;
const PAUSE = 2_000;
const MOST = 25;
/** Another version of the app may expect different answers. */
const version = Constants.expoConfig?.version ?? '';

/**
 * What is worth opening without a connection: shops and menus, which are public, what this country has, and the
 * delivery in a rider's hands. Orders, addresses, sales and earnings are never written to the phone's storage.
 */
const savedKind = ([what, which]: readonly unknown[]): boolean =>
  what === 'market' ||
  (APP === 'customer'
    ? what === 'categories' || what === 'store' || (what === 'businesses' && which !== 'search')
    : APP === 'rider' && what === 'jobs');

export function worthSaving({ queryKey, state }: Pick<Query, 'queryKey' | 'state'>): boolean {
  if (state.status !== 'success' || !savedKind(queryKey)) return false;
  // A customer's pin must not reach the phone's storage as part of what something is saved under.
  if (JSON.stringify(queryKey).includes('near=')) return false;
  if (queryKey[0] !== 'jobs') return true;
  // The list is worth it only while there is a delivery in hand; one delivery, only until it is finished.
  const data = state.data as { status?: string; active?: unknown };
  return 'offers' in data ? Boolean(data.active) : data.status === 'accepted' || data.status === 'picked_up';
}

/** Puts back what was saved within the last day. The pages then ask for newer as usual. */
export async function restore(client: QueryClient): Promise<void> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as {
      at: number;
      version: string;
      state: DehydratedState;
    } | null;
    if (saved && saved.version === version && Date.now() - saved.at < DAY) hydrate(client, saved.state);
  } catch {
    await forgetSaved();
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function keepSaving(client: QueryClient): () => void {
  const save = () => {
    timer = undefined;
    const state = dehydrate(client, {
      shouldDehydrateQuery: worthSaving,
      shouldDehydrateMutation: () => false,
    });
    state.queries = state.queries
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .slice(0, MOST);
    void AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), version, state })).catch(() => {});
  };
  return client.getQueryCache().subscribe(({ type, query }) => {
    // Also when a delivery is finished, so that customer's address leaves the phone.
    if ((type === 'updated' || type === 'removed') && savedKind(query.queryKey))
      timer ??= setTimeout(save, PAUSE);
  });
}

export async function forgetSaved(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

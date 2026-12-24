import type { Role } from '@kiosk/shared-types';
import {
  focusManager,
  onlineManager,
  QueryClient,
  useQuery,
  type QueryKey,
  type UseQueryOptions,
} from '@tanstack/react-query';
import * as Network from 'expo-network';
import { useIsFocused } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { useRole, useSession } from '@/stores/session';
import { usePlace } from '@/stores/place';
import { ApiError } from './api';
import { forgetDrafts } from './draft';
import { forgetSaved } from './saved';

onlineManager.setEventListener((setOnline) => {
  const apply = (s: Network.NetworkState) =>
    setOnline(s.isConnected !== false && s.isInternetReachable !== false);
  void Network.getNetworkStateAsync()
    .then(apply)
    .catch(() => {});
  const subscription = Network.addNetworkStateListener(apply);
  return () => subscription.remove();
});

// Nothing is loaded while the app is in the background.
if (Platform.OS !== 'web')
  AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));

export const DAY = 86_400_000;
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Kept for a day, so a page seen earlier still opens without a connection.
      gcTime: DAY,
      retryDelay: (tries) => Math.min(1000 * 2 ** tries, 15_000),
      // The server's answer won't change by asking again; a dropped connection might.
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    },
    mutations: { networkMode: 'always' },
  },
});

/** Every key starts with the active role, so switching role can clear exactly that role's data. */
export const useRoleKey = () => {
  const role = useRole();
  return (...key: QueryKey) => [role, ...key];
};

export function useRoleQuery<T>(
  key: QueryKey,
  queryFn: (context: { signal: AbortSignal }) => Promise<T>,
  options: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> = {},
) {
  const roleKey = useRoleKey();
  return useQuery({ ...options, queryKey: roleKey(...key), queryFn });
}

/**
 * For pages that keep themselves up to date. Tabs stay open behind each other, so one that isn't showing stops
 * asking, and catches up when it is opened again.
 */
export function usePolled<T>(
  key: QueryKey,
  queryFn: () => Promise<T>,
  every: number | undefined,
  options: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> = {},
) {
  const showing = useIsFocused();
  return useRoleQuery(key, queryFn, {
    ...options,
    ...(every && { refetchInterval: every, staleTime: every }),
    subscribed: showing,
  });
}

export const forgetRole = (role: Role) => queryClient.removeQueries({ queryKey: [role] });

/** Signs out on this phone and drops everything it had loaded. */
export async function leave(): Promise<void> {
  usePlace.getState().forget();
  await useSession.getState().signOut();
  queryClient.clear();
  await Promise.all([forgetSaved(), forgetDrafts()]);
}

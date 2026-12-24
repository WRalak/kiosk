import { watchNetwork } from '@kiosk/utilities/network';
import {
  focusManager,
  onlineManager,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { ApiError } from '.';
import { useSettings } from './settings';

onlineManager.setEventListener(watchNetwork);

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

export const useLoad = <T>(
  queryKey: QueryKey,
  queryFn: (context: { signal: AbortSignal }) => Promise<T>,
  options: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> = {},
) => useQuery({ ...options, queryKey, queryFn });

/** Runs something, then loads again every list that starts with one of `keys`. */
export function useAct<V = void, R = unknown>(
  run: (input: V) => Promise<R>,
  keys: string[],
  done?: (result: R, input: V) => void,
  options: Pick<UseMutationOptions, 'networkMode' | 'retry'> = {},
) {
  const client = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: run,
    onSuccess: done,
    onSettled: () => {
      for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
    },
  });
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
  const saver = useSettings((s) => s.saver);
  return useLoad(key, queryFn, {
    ...options,
    // Data saver asks a third as often. Pulling to refresh still works at once.
    ...(every && { refetchInterval: saver ? every * 3 : every, staleTime: every }),
    subscribed: showing,
  });
}

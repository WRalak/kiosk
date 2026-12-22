import type { Role } from '@kiosk/shared';
import {
  onlineManager,
  QueryClient,
  useQuery,
  type QueryKey,
  type UseQueryOptions,
} from '@tanstack/react-query';
import * as Network from 'expo-network';
import { useRole, useSession } from '@/stores/session';
import { ApiError } from './api';

onlineManager.setEventListener((setOnline) => {
  const apply = (s: Network.NetworkState) =>
    setOnline(s.isConnected !== false && s.isInternetReachable !== false);
  void Network.getNetworkStateAsync()
    .then(apply)
    .catch(() => {});
  const subscription = Network.addNetworkStateListener(apply);
  return () => subscription.remove();
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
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
  queryFn: () => Promise<T>,
  options: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> = {},
) {
  const roleKey = useRoleKey();
  return useQuery({ ...options, queryKey: roleKey(...key), queryFn });
}

export const forgetRole = (role: Role) => queryClient.removeQueries({ queryKey: [role] });

/** Signs out on this phone and drops everything it had loaded. */
export async function leave(): Promise<void> {
  await useSession.getState().signOut();
  queryClient.clear();
}

import type { StaffPermission } from '@kiosk/shared-types';
import { businessOrder, businessOrdersResponse, businessProductsResponse, businessResponse, riderEarnings, riderJob, riderJobsResponse, riderResponse } from '@kiosk/validation';
import { useMutation, useQueryClient, type UseMutationOptions } from '@tanstack/react-query';
import { api } from './api';
import { usePolled, useRoleKey, useRoleQuery } from './query';

/** Runs something, then loads again every list in this role that starts with one of `keys`. */
export function useAct<V = void, R = unknown>(
  run: (input: V) => Promise<R>,
  keys: string[],
  done?: (result: R, input: V) => void,
  options: Pick<UseMutationOptions, 'networkMode' | 'retry'> = {},
) {
  const client = useQueryClient();
  const roleKey = useRoleKey();
  return useMutation({
    ...options,
    mutationFn: run,
    onSuccess: done,
    onSettled: () => {
      for (const key of keys) void client.invalidateQueries({ queryKey: roleKey(key) });
    },
  });
}

// ---- Business ----
export const useShop = () => useRoleQuery(['shop'], () => api('GET', '/v1/business/me', businessResponse));
export function useCan(permission: StaffPermission): boolean {
  return useShop().data?.permissions.includes(permission) ?? false;
}
export const useShopOrders = () =>
  usePolled(['orders'], () => api('GET', '/v1/business/orders', businessOrdersResponse), 15_000);
export const useShopOrder = (id: string) =>
  usePolled(['orders', id], () => api('GET', `/v1/business/orders/${id}`, businessOrder), 15_000);
export const useShopProducts = () =>
  useRoleQuery(['products'], () => api('GET', '/v1/business/products', businessProductsResponse));

// ---- Rider ----
export const useRider = () =>
  useRoleQuery(['rider'], () => api('GET', '/v1/rider/me', riderResponse), { refetchInterval: 60_000 });
export const useJobs = () =>
  usePolled(['jobs'], () => api('GET', '/v1/rider/jobs', riderJobsResponse), 10_000);
export const useJob = (id: string) =>
  useRoleQuery(['jobs', id], () => api('GET', `/v1/rider/jobs/${id}`, riderJob));
export const useEarnings = () =>
  useRoleQuery(['earnings'], () => api('GET', '/v1/rider/earnings', riderEarnings));

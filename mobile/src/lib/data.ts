import { ESTATE_CENTRES, type Estate } from '@kiosk/shared-types';
import { addressesResponse, businessesResponse, categoriesResponse, customerOrder, customerOrdersResponse, okResponse, productsResponse, storefrontResponse, type BusinessCard } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSession } from '@/stores/session';
import { usePlace } from '@/stores/place';
import { api } from './api';
import { usePolled, useRoleKey, useRoleQuery } from './query';

export const nearParam = (estate: Estate) => `near=${ESTATE_CENTRES[estate].join(',')}`;

export function useAddresses() {
  const signedIn = useSession((s) => s.signedIn);
  return useRoleQuery(['addresses'], () => api('GET', '/v1/customer/addresses', addressesResponse), {
    enabled: signedIn,
  });
}

/** The saved address in use. If the chosen one has gone, the first saved one takes over. */
export function useChosenAddress() {
  const { data } = useAddresses();
  const { addressId, estate } = usePlace();
  const list = data?.addresses ?? [];
  const address = list.find((a) => a.id === addressId) ?? list[0] ?? null;
  const at = address?.estate ?? estate;
  // Only the estate is remembered, so the right shops show before the address has loaded, or without a connection.
  useEffect(() => {
    usePlace.setState({ estate: at });
  }, [at]);
  return { address, estate: at };
}

export function useStore(id: string | undefined) {
  const { estate } = useChosenAddress();
  return useRoleQuery(
    ['store', id, estate],
    () => api('GET', `/v1/catalog/businesses/${id}?${nearParam(estate)}`, storefrontResponse),
    { enabled: Boolean(id) },
  );
}
export const useCategories = () =>
  useRoleQuery(['categories'], () => api('GET', '/v1/catalog/categories', categoriesResponse), {
    staleTime: 10 * 60_000,
  });
export const useProducts = (id: string | undefined) =>
  useRoleQuery(
    ['store', id, 'products'],
    ({ signal }) =>
      api('GET', `/v1/catalog/businesses/${id}/products`, productsResponse, undefined, { signal }),
    { enabled: Boolean(id) },
  );

export function useOrders(view: 'active' | 'past') {
  const signedIn = useSession((s) => s.signedIn);
  return usePolled(
    ['orders', view],
    () => api('GET', `/v1/customer/orders?view=${view}`, customerOrdersResponse),
    view === 'active' ? 15_000 : undefined,
    { enabled: signedIn },
  );
}
export const useOrder = (id: string, poll?: number) =>
  usePolled(['orders', id], () => api('GET', `/v1/customer/orders/${id}`, customerOrder), poll);

export function useFavourites() {
  const { signedIn } = useSession();
  const estate = useChosenAddress().estate;
  return useRoleQuery(
    ['favourites', estate],
    () => api('GET', `/v1/customer/favourites?${nearParam(estate)}`, businessesResponse),
    { enabled: signedIn },
  );
}

export function useSaveFavourite(business: Pick<BusinessCard, 'id'>) {
  const client = useQueryClient();
  const key = useRoleKey();
  return useMutation({
    mutationFn: (save: boolean) =>
      api(save ? 'PUT' : 'DELETE', `/v1/customer/favourites/${business.id}`, okResponse),
    onSettled: () => client.invalidateQueries({ queryKey: key('favourites') }),
  });
}

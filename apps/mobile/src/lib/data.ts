import {
  addressesResponse,
  businessesResponse,
  categoriesResponse,
  customerOrder,
  customerOrdersResponse,
  ESTATE_CENTRES,
  okResponse,
  productsResponse,
  storefrontResponse,
  type BusinessCard,
  type Estate,
} from '@kiosk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/stores/session';
import { usePlace } from '@/stores/place';
import { api } from './api';
import { useRoleKey, useRoleQuery } from './query';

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
  return { address, estate: address?.estate ?? estate };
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
    () => api('GET', `/v1/catalog/businesses/${id}/products`, productsResponse),
    { enabled: Boolean(id) },
  );

export function useOrders(view: 'active' | 'past') {
  const signedIn = useSession((s) => s.signedIn);
  return useRoleQuery(
    ['orders', view],
    () => api('GET', `/v1/customer/orders?view=${view}`, customerOrdersResponse),
    { enabled: signedIn, ...(view === 'active' && { refetchInterval: 15_000 }) },
  );
}
export const useOrder = (id: string, poll?: number) =>
  useRoleQuery(['orders', id], () => api('GET', `/v1/customer/orders/${id}`, customerOrder), {
    refetchInterval: poll,
  });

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

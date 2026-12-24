import {
  addressesResponse,
  businessesResponse,
  categoriesResponse,
  customerOrder,
  customerOrdersResponse,
  okResponse,
  productsResponse,
  storefrontResponse,
  type BusinessCard,
} from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSession } from '@kiosk/authentication';
import { usePlace } from '@/stores/place';
import { api } from '@kiosk/api-client';
import { marketNow, zoneAt } from '@kiosk/api-client/market';
import { usePolled, useLoad } from '@kiosk/api-client/query';

/** Where to look from. An estate this phone doesn't know yet looks from the first one it does. */
export const nearParam = (estate: string) => {
  const zone = zoneAt(estate) ?? marketNow().zones[0];
  return zone ? `near=${zone.lng},${zone.lat}` : '';
};
/** An address the way people there say it, most useful part first. */
export const addressLine = (a: {
  house: string | null;
  building: string;
  street: string | null;
  landmark: string;
}) => [a.house, a.building, a.street, a.landmark].filter(Boolean).join(' · ');

export function useAddresses() {
  const signedIn = useSession((s) => s.signedIn);
  return useLoad(['addresses'], () => api('GET', '/v1/customer/addresses', addressesResponse), {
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
  return useLoad(
    ['store', id, estate],
    () => api('GET', `/v1/catalog/businesses/${id}?${nearParam(estate)}`, storefrontResponse),
    { enabled: Boolean(id) },
  );
}
export const useCategories = () =>
  useLoad(['categories'], () => api('GET', '/v1/catalog/categories', categoriesResponse), {
    staleTime: 10 * 60_000,
  });
export const useProducts = (id: string | undefined) =>
  useLoad(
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
  return useLoad(
    ['favourites', estate],
    () => api('GET', `/v1/customer/favourites?${nearParam(estate)}`, businessesResponse),
    { enabled: signedIn },
  );
}

export function useSaveFavourite(business: Pick<BusinessCard, 'id'>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (save: boolean) =>
      api(save ? 'PUT' : 'DELETE', `/v1/customer/favourites/${business.id}`, okResponse),
    onSettled: () => client.invalidateQueries({ queryKey: ['favourites'] }),
  });
}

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
import { queryClient, usePolled, useLoad } from '@kiosk/api-client/query';

/** Where to look from, and where it would go, so only shops that can serve that place are listed. An estate this phone doesn't know yet looks from the first one it does. */
const nearParam = (estate: string, at?: { lng: number; lat: number } | null) => {
  const zone = zoneAt(estate) ?? marketNow().zones[0];
  // Someone who hasn't chosen yet looks from the first neighbourhood there is. Anyone else sees what reaches them.
  const to = zoneAt(estate) || estate !== usePlace.getInitialState().estate ? estate : zone?.estate;
  // A saved pin prices the trip as the checkout will. Without one, both use the middle of the neighbourhood.
  const from = at ?? zone;
  return [from && `near=${from.lng},${from.lat}`, to && `to=${encodeURIComponent(to)}`]
    .filter(Boolean)
    .join('&');
};
/** An address the way people there say it, most useful part first. */
export const addressLine = (a: {
  house: string | null;
  building: string;
  street: string | null;
  landmark: string;
}) => [a.house, a.building, a.street, a.landmark].filter(Boolean).join(' · ');

const addresses = {
  queryKey: ['addresses'],
  queryFn: () => api('GET', '/v1/customer/addresses', addressesResponse),
};
export function useAddresses() {
  const signedIn = useSession((s) => s.signedIn);
  return useLoad(addresses.queryKey, addresses.queryFn, { enabled: signedIn });
}
const inUse = <T extends { id: string }>(list: readonly T[], id: string | null): T | null =>
  list.find((a) => a.id === id) ?? list[0] ?? null;

/** Where to ask the server from, with the saved pin if there is one. Waits for the addresses if they aren't here yet. */
export async function askFrom(): Promise<string> {
  const { addressId, estate } = usePlace.getState();
  const list = useSession.getState().signedIn
    ? (await queryClient.fetchQuery({ ...addresses, staleTime: 30_000 })).addresses
    : [];
  const address = inUse(list, addressId);
  return nearParam(address?.estate ?? estate, address?.location);
}

/** The saved address in use. If the chosen one has gone, the first saved one takes over. */
export function useChosenAddress() {
  const { data } = useAddresses();
  const { addressId, seenId, estate } = usePlace();
  const address = inUse(data?.addresses ?? [], addressId);
  const at = address?.estate ?? estate;
  const id = data ? (address?.id ?? null) : (addressId ?? seenId);
  // Only the estate and an id are remembered, so the right shops show before the address has loaded, or without a
  // connection.
  useEffect(() => {
    usePlace.setState({ estate: at, seenId: id });
  }, [at, id]);
  // What shops are saved under on the phone. Never the pin, which would then be in plain storage.
  return { address, estate: at, spot: `${at}/${id ?? ''}` };
}

export function useStore(id: string | undefined) {
  const { spot } = useChosenAddress();
  return useLoad(
    ['store', id, spot],
    async () => api('GET', `/v1/catalog/businesses/${id}?${await askFrom()}`, storefrontResponse),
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
  const { spot } = useChosenAddress();
  return useLoad(
    ['favourites', spot],
    async () => api('GET', `/v1/customer/favourites?${await askFrom()}`, businessesResponse),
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

import type { z } from 'zod';
import {
  addressesResponse,
  businessesResponse,
  categoriesResponse,
  customerOrder,
  customerOrdersResponse,
  okResponse,
  productsResponse,
  recipientsResponse,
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
const recipients = {
  queryKey: ['recipients'],
  queryFn: () => api('GET', '/v1/customer/recipients', recipientsResponse),
};
/** People this customer orders for, and whether KIOSK offers that now. */
export function useRecipients() {
  const signedIn = useSession((s) => s.signedIn);
  return useLoad(recipients.queryKey, recipients.queryFn, { enabled: signedIn });
}
const inUse = <T extends { id: string }>(list: readonly T[], id: string | null): T | null =>
  list.find((a) => a.id === id) ?? list[0] ?? null;

/** Where to ask the server from, with the saved pin if there is one. Waits for the addresses if they aren't here yet. */
export async function askFrom(): Promise<string> {
  const { addressId, estate, recipientId } = usePlace.getState();
  const { signedIn } = useSession.getState();
  if (signedIn && recipientId) {
    const people = await queryClient.fetchQuery({ ...recipients, staleTime: 30_000 });
    const to = people.recipients.find((r) => r.id === recipientId);
    if (to) return nearParam(to.estate, to.location);
  }
  const list = signedIn ? (await queryClient.fetchQuery({ ...addresses, staleTime: 30_000 })).addresses : [];
  const address = inUse(list, addressId);
  return nearParam(address?.estate ?? estate, address?.location);
}

/**
 * Where an order would go: to someone else if they were chosen, or to the saved address in use. If the chosen address
 * has gone, the first saved one takes over.
 */
export function useChosenAddress() {
  const { data } = useAddresses();
  const people = useRecipients().data;
  const { addressId, seenId, estate, recipientId } = usePlace();
  const recipient = people?.recipients.find((r) => r.id === recipientId) ?? null;
  /** Not known yet whether the person chosen before is still there. */
  const waiting = Boolean(recipientId) && !people;
  const address = inUse(data?.addresses ?? [], addressId);
  const at = recipient?.estate ?? (waiting ? estate : (address?.estate ?? estate));
  const id = data ? (address?.id ?? null) : (addressId ?? seenId);
  const gone = Boolean(recipientId) && Boolean(people) && !recipient;
  // Only the estate and an id are remembered, so the right shops show before the address has loaded, or without a
  // connection.
  useEffect(() => {
    usePlace.setState({ estate: at, seenId: id, ...(gone && { recipientId: null }) });
  }, [at, id, gone]);
  // What shops are saved under on the phone. Never the pin, which would then be in plain storage.
  return {
    address,
    recipient,
    estate: at,
    spot: `${at}/${(waiting ? recipientId : recipient?.id) ?? id ?? ''}`,
  };
}

/** Whether something can go in the basket: the shop is open, or takes orders for later. */
export const canOrder = (store: z.output<typeof storefrontResponse> | undefined): boolean =>
  !store || store.openNow || store.hours.takesScheduled;
export function useStore(id: string | undefined, { fresh = false } = {}) {
  const { spot } = useChosenAddress();
  return useLoad(
    ['store', id, spot],
    async () => api('GET', `/v1/catalog/businesses/${id}?${await askFrom()}`, storefrontResponse),
    {
      enabled: Boolean(id),
      // Asks again when the shop opens or closes, and each minute in case someone closed it by hand, so an open page never goes on offering what can't be ordered.
      refetchInterval: ({ state }) => {
        const next = state.data?.hours.changesAt;
        return next ? Math.min(Math.max(Date.parse(next) - Date.now() + 1000, 15_000), 60_000) : 60_000;
      },
      ...(fresh && { staleTime: 0 }),
    },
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

export function useSavedProducts() {
  const signedIn = useSession((s) => s.signedIn);
  return useLoad(['saved-products'], () => api('GET', '/v1/customer/saved-products', productsResponse), {
    enabled: signedIn,
  });
}

export function useSaveProduct(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (save: boolean) =>
      api(save ? 'PUT' : 'DELETE', `/v1/customer/saved-products/${id}`, okResponse),
    onSettled: () => client.invalidateQueries({ queryKey: ['saved-products'] }),
  });
}

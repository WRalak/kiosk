import { ESTATE_CENTRES, FIRST_CATEGORIES, here, HOME_COUNTRY, VEHICLES } from '@kiosk/shared-types';
import { marketResponse, type Market } from '@kiosk/validation';
import { api } from '.';
import { DAY, queryClient, useLoad } from './query';
import { useSettings } from './settings';

/** Used until the first answer, so the app opens without a connection: the launch city as the app was built. */
const BUILT_IN: Market = {
  country: HOME_COUNTRY,
  open: [HOME_COUNTRY],
  languages: ['en'],
  paymentMethods: ['mpesa'],
  // Nothing with a minimum age until the server says it may be sold.
  categories: FIRST_CATEGORIES.filter((c) => !c.parent && !c.restricted).map((c) => c.key),
  categoryList: FIRST_CATEGORIES.map((c) => ({
    ...c,
    parent: c.parent ?? null,
    restricted: c.restricted ?? false,
  })),
  vehicles: [...VEHICLES],
  zones: Object.entries(ESTATE_CENTRES).map(([estate, [lng, lat]]) => ({
    estate,
    city: 'Mombasa',
    region: 'Mombasa',
    lng,
    lat,
  })),
};

/** This country's neighbourhoods, languages and ways to pay, as staff have set them. */
export function useMarket(): Market {
  const country = useSettings((s) => s.country);
  const { data } = useLoad(['market', country], () => api('GET', '/v1/market', marketResponse), {
    staleTime: DAY / 24,
  });
  return data ?? { ...BUILT_IN, country, zones: country === HOME_COUNTRY ? BUILT_IN.zones : [] };
}

/** The same, for code outside a page. */
export const marketNow = (): Market => queryClient.getQueryData<Market>(['market', here().code]) ?? BUILT_IN;
export const zoneAt = (estate: string) => marketNow().zones.find((z) => z.estate === estate);

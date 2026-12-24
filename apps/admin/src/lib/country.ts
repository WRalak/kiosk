import 'server-only';
import { COUNTRY_CODES, HOME_COUNTRY, setHere, type CountryCode } from '@kiosk/shared-types';
import { cookies } from 'next/headers';
import { cache } from 'react';

export const COOKIE = 'kiosk_country';
/** One box for each request, so two people looking at two countries never see each other's money. */
const box = cache((): { code: CountryCode } => ({ code: HOME_COUNTRY }));
setHere(() => box().code);

/** The country this member of staff has chosen. It opens nothing: the API checks it against their account. */
export async function pickCountry(): Promise<CountryCode> {
  const chosen = (await cookies()).get(COOKIE)?.value;
  const code = COUNTRY_CODES.find((c) => c === chosen) ?? HOME_COUNTRY;
  box().code = code;
  return code;
}

'use client';

import { COUNTRIES, HOME_COUNTRY, setHere, type CountryCode } from '@kiosk/shared-types';
import type { AdminUser } from '@kiosk/validation';
import { createContext, useContext, type ReactNode } from 'react';
import { chooseCountry } from '@/lib/actions';

let code: CountryCode = HOME_COUNTRY;
setHere(() => code);
const work = (country: CountryCode) => void (code = country);

const Zones = createContext<AdminUser['zones']>([]);
/** This country's neighbourhoods, for every form and map in the console. */
export const useZones = () => useContext(Zones);

/** Tells the parts of the page that run in the browser which country's money and clock to use. */
export function InCountry({ me, children }: { me: AdminUser; children: ReactNode }) {
  work(me.country);
  return <Zones value={me.zones}>{children}</Zones>;
}

/** Shown only to staff who work in more than one country. */
export function CountrySwitch({ me }: { me: AdminUser }) {
  if (me.countries.length < 2) return null;
  return (
    <form action={chooseCountry} className="">
      <label className="sr-only" htmlFor="country">
        Country
      </label>
      <select
        id="country"
        name="country"
        defaultValue={me.country}
        onChange={(e) => e.target.form?.requestSubmit()}
        className="min-h-9 rounded-lg border border-line bg-white px-2 text-[13px] font-semibold"
      >
        {me.countries.map((c) => (
          <option key={c} value={c}>
            {COUNTRIES[c].name}
          </option>
        ))}
      </select>
    </form>
  );
}

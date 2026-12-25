'use client';

import { COUNTRIES, HOME_COUNTRY, setHere, type AdminPower, type CountryCode } from '@kiosk/shared-types';
import type { AdminUser } from '@kiosk/validation';
import { createContext, useContext, type ReactNode } from 'react';
import { chooseCountry } from '@/lib/actions';
import { nameCategories } from '@/lib/format';
import { kindOf, partsOf, type ActionName } from '@/lib/actions-list';

let code: CountryCode = HOME_COUNTRY;
setHere(() => code);
const work = (country: CountryCode) => void (code = country);

const Zones = createContext<AdminUser['zones']>([]);
/** This country's neighbourhoods, for every form and map in the console. */
export const useZones = () => useContext(Zones);

const Mine = createContext<AdminUser | null>(null);
/** Whether a button for this is any use to the person signed in. The API decides again when it is pressed. */
export function useMay(action: ActionName) {
  const me = useContext(Mine);
  const kind = kindOf(action);
  if (kind && me?.without.includes(kind)) return false;
  const parts = partsOf(action);
  return !parts.length || !me || parts.some((p) => me.manage.includes(p));
}
export const usePower = (power: AdminPower) => useContext(Mine)?.powers.includes(power) ?? false;

const MapsKey = createContext<string | undefined>(undefined);
/** Empty when the owner hasn't set one, and maps are then a sketch. */
export const useMapsKey = () => useContext(MapsKey);

/** Tells the parts of the page that run in the browser which country's money and clock to use. */
export function InCountry({
  me,
  mapsKey,
  children,
}: {
  me: AdminUser;
  mapsKey?: string;
  children: ReactNode;
}) {
  work(me.country);
  nameCategories(me.categories);
  return (
    <Mine value={me}>
      <Zones value={me.zones}>
        <MapsKey value={mapsKey}>{children}</MapsKey>
      </Zones>
    </Mine>
  );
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

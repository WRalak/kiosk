import {
  COUNTRIES,
  HOME_COUNTRY,
  LAUNCH_CHECKS,
  type Country,
  type PaymentMethod,
} from '@kiosk/shared-types';
import {
  adminCountries,
  adminZones,
  newZoneBody,
  objectId,
  okResponse,
  openCountryBody,
  signCheckBody,
  staffCountriesBody,
} from '@kiosk/validation';
import { z } from 'zod';
import type { Deps } from '../app';
import { countryNow, inCountry } from '../country';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import { AdminSession, AdminUser } from '../models/admin';
import { Zone } from '../models/commerce';
import { CountryState } from '../models/ops';
import { configAt } from '../services/config';
import { forgetCountries, setOpen, signCheck, stillNeeded } from '../services/countries';
import { gatewayFor } from '../services/gateways';
import { forgetZones, squareAround } from '../services/zones';
import { act, needPower } from './console';

/** Countries, and which staff work in each. A country opens only when every check has a name beside it. */
export function countryRoutes(
  api: Api,
  deps: Deps,
  zoneList: () => Promise<z.input<typeof adminZones>>,
): void {
  const { requireSection } = guards(deps);
  const common = { tag: 'Admin', security: 'admin' } as const;
  const settings = { ...common, use: requireSection('settings') } as const;

  const one = async (country: Country) => {
    const [state, checkout, needed] = await Promise.all([
      CountryState.findById(country.code),
      configAt('checkout'),
      stillNeeded(deps),
    ]);
    const home = country.code === HOME_COUNTRY;
    return {
      code: country.code,
      name: country.name,
      currency: country.currency.code,
      home,
      open: home || Boolean(state?.open),
      methods: Object.entries(country.payments).map(([method, provider]) => ({
        method: method as PaymentMethod,
        on: method === 'cash' ? checkout.cashOnDelivery : checkout.methods.includes(method as PaymentMethod),
        ready: method === 'cash' || Boolean(provider && gatewayFor(deps, provider)),
      })),
      checks: LAUNCH_CHECKS.map((check) => {
        const signed = state?.checks.find((c) => c.check === check);
        return {
          check,
          signed: signed ? { by: signed.by, at: signed.at.toISOString(), note: signed.note } : null,
        };
      }),
      legal: country.legal,
      needed,
    };
  };
  const list = async (): Promise<z.input<typeof adminCountries>> => ({
    countries: await Promise.all(Object.values(COUNTRIES).map((c) => inCountry(c.code, () => one(c)))),
  });

  api.route({
    ...settings,
    method: 'get',
    path: '/v1/admin/countries',
    summary: 'Every country KIOSK knows, and what stands between it and opening',
    response: adminCountries,
    handler: list,
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/countries/check',
    summary: 'Sign that something has been checked for this country',
    body: signCheckBody,
    response: adminCountries,
    handler: async ({ body }, req) => {
      await needPower(req, 'staff');
      const { email } = adminOf(req).user;
      await act(
        req,
        `Signed the ${body.check} check: ${body.note}`,
        COUNTRIES[countryNow()].name,
        (session) => signCheck(body.check, body.note, email, session),
      );
      return list();
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/countries/open',
    summary: 'Open this country to customers, or close it. Opening needs every check.',
    body: openCountryBody,
    response: adminCountries,
    handler: async ({ body }, req) => {
      await needPower(req, 'staff');
      const { email } = adminOf(req).user;
      await act(req, body.open ? 'Opened a country' : 'Closed a country', COUNTRIES[countryNow()].name, (s) =>
        setOpen(deps, body.open, email, s),
      );
      forgetCountries();
      return list();
    },
  });
  api.route({
    ...common,
    use: requireSection('admins', 'view'),
    method: 'put',
    path: '/v1/admin/staff/:id/countries',
    summary: 'Choose which countries someone works in',
    params: z.object({ id: objectId }),
    body: staffCountriesBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'staff');
      const user = await AdminUser.findById(params.id);
      if (!user) throw notFound('Staff member not found.');
      if (user.id === adminOf(req).user.id)
        throw new ApiError(409, 'NOT_YOURSELF', 'Someone else has to change your account.');
      const countries = [...new Set(body.countries)];
      await act(
        req,
        `Set countries to ${countries.join(', ')}`,
        user.email,
        async (session) => {
          await AdminUser.updateOne({ id: user.id }, { $set: { countries } }, { session });
          await AdminSession.deleteMany({ adminUserId: user.id }, { session });
        },
        { subject: ['staff', user.id], before: { countries: user.countries }, after: { countries } },
      );
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    use: requireSection('zones'),
    method: 'post',
    path: '/v1/admin/zones',
    summary: 'Add a neighbourhood, in any city of this country',
    status: 201,
    body: newZoneBody,
    response: adminZones,
    handler: async ({ body }, req) => {
      const { lng, lat, halfKm, ...zone } = body;
      if (await Zone.exists({ estate: zone.estate }))
        throw new ApiError(409, 'ZONE_EXISTS', 'There is already a neighbourhood with that name.');
      await act(req, `Added a neighbourhood in ${zone.city}`, zone.estate, (session) =>
        Zone.create([{ ...zone, centre: [lng, lat], polygon: squareAround([lng, lat], halfKm) }], {
          session,
        }),
      );
      forgetZones();
      return zoneList();
    },
  });
}

import { COUNTRY_CODES, HOME_COUNTRY, type CountryCode } from '@kiosk/shared-types';
import type { RequestHandler } from 'express';
import { inCountry } from '../country';
import { ApiError } from '../http/errors';
import { notOpen, openCountries } from '../services/countries';

/**
 * The country a guest is looking at. It opens nothing by itself: a session replaces it with the account's own
 * country, and the console's is checked against what that member of staff may see.
 */
export const country: RequestHandler = async (req, _res, next) => {
  const asked = req.get('x-country') ?? HOME_COUNTRY;
  if (!(COUNTRY_CODES as readonly string[]).includes(asked))
    throw new ApiError(400, 'BAD_COUNTRY', 'KIOSK doesn’t know that country.');
  const code = asked as CountryCode;
  if (!req.path.startsWith('/v1/admin/') && !(await openCountries()).includes(code)) throw notOpen(code);
  inCountry(code, next);
};

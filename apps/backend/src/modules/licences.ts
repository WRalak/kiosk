import { businessLicences, licenceBody } from '@kiosk/validation';
import { zoneOffset } from '@kiosk/utilities';
import type { z } from 'zod';
import type { Deps } from '../app';
import { transaction } from '../db';
import { ApiError } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, staffOf } from '../middleware/auth';
import { Product } from '../models/marketplace';
import { Licence } from '../models/restricted';
import { consume } from '../services/rate-limit';
import {
  endOfDay,
  isRestrictedShop,
  noted,
  RESTRICTED,
  restrictedNow,
  toLicence,
} from '../services/restricted';
import { attachFile } from '../services/storage';

/** What a shop needs before it may sell goods with a minimum age. A paused shop can still send a new licence. */
export function licenceRoutes(api: Api, deps: Deps): void {
  const { requireStaff } = guards(deps);
  const common = {
    tag: 'Business',
    security: 'session',
    use: requireStaff('profile'),
    path: '/v1/business/licences',
    response: businessLicences,
  } as const;

  const view = async (businessId: string): Promise<z.input<typeof businessLicences>> => {
    const [rule, licences, needed, marked] = await Promise.all([
      restrictedNow(),
      Licence.find({ businessId }).sort({ createdAt: -1 }).limit(50),
      isRestrictedShop(businessId),
      Product.count({ businessId, available: true, $sql: RESTRICTED }),
    ]);
    const selling = rule.sellers.includes(businessId);
    return {
      open: rule.live,
      selling,
      needed,
      minimumAge: rule.config.minimumAge,
      terms: rule.config.terms,
      version: rule.version,
      required: rule.config.licences,
      licences: licences.map(toLicence),
      hiddenProducts: selling ? 0 : marked,
    };
  };

  api.route({
    ...common,
    method: 'get',
    summary: 'Licences this shop has sent, and what it still needs to sell age-restricted goods',
    handler: async (_input, req) => view(staffOf(req).businessId),
  });

  api.route({
    ...common,
    method: 'post',
    summary: 'Send a licence for KIOSK to check. Nothing can be sold on it until staff approve it.',
    status: 201,
    body: licenceBody,
    handler: async ({ body: { file, expiresOn, acceptTerms, ...details } }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account.id;
      const { config, version, live } = await restrictedNow();
      if (!live)
        throw new ApiError(
          409,
          'RESTRICTED_OFF',
          'KIOSK doesn’t sell age-restricted goods here at the moment.',
        );
      if (!config.licences.includes(details.kind))
        throw new ApiError(400, 'NO_LICENCE_KIND', 'Choose the licence from the list.');
      if (acceptTerms !== version)
        throw new ApiError(409, 'TERMS_CHANGED', 'Read and accept the terms first.');
      const expiresAt = endOfDay(expiresOn, zoneOffset());
      if (expiresAt <= new Date()) throw new ApiError(400, 'EXPIRED', 'That licence has already run out.');
      if (await Licence.exists({ businessId, kind: details.kind, status: 'pending' }))
        throw new ApiError(409, 'ALREADY_PENDING', 'KIOSK is already checking this licence.');
      await consume(`licence:${businessId}`, 10, 86_400);
      const fileKey = await attachFile(deps.storage, file, 'document', by);
      await transaction(async (session) => {
        const licence = await Licence.create(
          { ...details, businessId, fileKey, expiresAt, terms: version, sentBy: by },
          { session },
        );
        await noted(
          'licence_sent',
          { businessId, licenceId: licence.id, by, detail: `${details.kind}. Accepted terms ${version}` },
          session,
        );
      });
      return view(businessId);
    },
  });
}

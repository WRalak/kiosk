import { api } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { useLoad } from '@kiosk/api-client/query';
import { noticesResponse } from '@kiosk/validation';

export const NOTICES = ['notices', APP];
/** Messages from KIOSK that are kept in the app. */
export const useNotices = (enabled = true) =>
  useLoad(NOTICES, () => api('GET', '/v1/me/notices', noticesResponse), {
    enabled,
    staleTime: 0,
  });

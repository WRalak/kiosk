import { api } from '@kiosk/api-client';
import { useLoad, usePolled } from '@kiosk/api-client/query';
import { riderEarnings, riderJob, riderJobsResponse, riderResponse } from '@kiosk/validation';

export const useRider = () =>
  useLoad(['rider'], () => api('GET', '/v1/rider/me', riderResponse), { refetchInterval: 60_000 });
export const useJobs = () =>
  usePolled(['jobs'], () => api('GET', '/v1/rider/jobs', riderJobsResponse), 10_000);
export const useJob = (id: string) =>
  useLoad(['jobs', id], () => api('GET', `/v1/rider/jobs/${id}`, riderJob));
export const useEarnings = () => useLoad(['earnings'], () => api('GET', '/v1/rider/earnings', riderEarnings));

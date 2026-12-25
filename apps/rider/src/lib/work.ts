import { api } from '@kiosk/api-client';
import { useAct, useLoad, usePolled } from '@kiosk/api-client/query';
import { riderEarnings, riderJob, riderJobsResponse, riderResponse } from '@kiosk/validation';
import { useRouter } from 'expo-router';

export const useRider = () =>
  useLoad(['rider'], () => api('GET', '/v1/rider/me', riderResponse), { refetchInterval: 60_000 });
export const useJobs = () =>
  usePolled(['jobs'], () => api('GET', '/v1/rider/jobs', riderJobsResponse), 10_000);
export const useJob = (id: string) =>
  useLoad(['jobs', id], () => api('GET', `/v1/rider/jobs/${id}`, riderJob));
export const useEarnings = () => useLoad(['earnings'], () => api('GET', '/v1/rider/earnings', riderEarnings));
/** Takes a job and opens it. The server decides who was first. */
export function useAccept() {
  const router = useRouter();
  return useAct(
    (id: string) => api('POST', `/v1/rider/jobs/${id}/accept`, riderJob),
    ['jobs', 'rider'],
    (job) => router.push(`/job/${job.id}`),
  );
}

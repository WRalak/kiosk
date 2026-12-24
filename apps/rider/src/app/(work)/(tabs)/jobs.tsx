import { formatMoney } from '@kiosk/utilities';
import { okResponse, riderJob, type RiderJob } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Briefcase, MapPin, Store } from '@kiosk/ui/icons';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { OnlineCard } from '@/components/online';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import { Badge, Button, Card, colors, ErrorText, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import { useJobs, useRider } from '@/lib/work';

export default function Jobs() {
  const router = useRouter();
  const rider = useRider().data;
  const jobs = useJobs();
  const accept = useAct(
    (id: string) => api('POST', `/v1/rider/jobs/${id}/accept`, riderJob),
    ['jobs', 'rider'],
    (job) => router.push(`/job/${job.id}`),
  );
  const decline = useAct((id: string) => api('POST', `/v1/rider/jobs/${id}/decline`, okResponse), ['jobs']);
  const error = accept.error ?? decline.error;
  const busy = accept.isPending || decline.isPending;
  const online = rider && rider.status !== 'offline';
  return (
    <Screen top={18} refresh={{ busy: jobs.isRefetching && !jobs.isPending, go: () => void jobs.refetch() }}>
      <Row>
        <Text v="h1" style={{ flex: 1 }}>
          {t('tab.jobs')}
        </Text>
        {rider && <Badge tone={online ? 'green' : 'sand'} label={t(online ? 'ride.on' : 'ride.off')} />}
      </Row>
      {error && <ErrorText>{message(error)}</ErrorText>}
      {rider && !online ? (
        <OnlineCard />
      ) : (
        <Loaded query={jobs} bones={<Bones of="row" count={3} />}>
          {({ active, offers }) => (
            <>
              {active && (
                <JobCard job={active}>
                  <Button
                    kind="green"
                    label={t('ride.open')}
                    onPress={() => router.push(`/job/${active.id}`)}
                  />
                </JobCard>
              )}
              {!active &&
                offers.map((job) => (
                  <JobCard key={job.id} job={job}>
                    <Row>
                      <Button
                        kind="outline"
                        style={{ flex: 0.6 }}
                        label={t('ride.decline')}
                        disabled={busy}
                        onPress={() => decline.mutate(job.id)}
                      />
                      <Button
                        kind="green"
                        style={{ flex: 1 }}
                        label={t('ride.accept')}
                        busy={accept.isPending && accept.variables === job.id}
                        disabled={busy}
                        onPress={() => accept.mutate(job.id)}
                      />
                    </Row>
                  </JobCard>
                ))}
              {!active && !offers.length && (
                <Notice icon={Briefcase} title={t('ride.noJobs')} body={t('ride.noJobsBody')} />
              )}
            </>
          )}
        </Loaded>
      )}
    </Screen>
  );
}

function JobCard({ job, children }: { job: RiderJob; children: ReactNode }) {
  const stop = (icon: typeof Store, title: string, detail: string, key: string) => {
    const Icon = icon;
    return (
      <Row key={key} gap={12} style={{ alignItems: 'flex-start' }}>
        <Icon size={18} color={icon === Store ? colors.charcoal : colors.green} style={{ marginTop: 2 }} />
        <View style={{ flex: 1 }}>
          <Text v="strong">{title}</Text>
          <Text v="small">{detail}</Text>
        </View>
      </Row>
    );
  };
  return (
    <Card border={job.drops.length > 1 || job.status !== 'offered' ? colors.green : 'transparent'}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text v="tiny">{t('ride.youEarn')}</Text>
          <Text v="h1" color={colors.green}>
            {formatMoney(job.earnings)}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Text v="strong">{t('ride.trip', { km: job.distanceKm.toFixed(1), n: job.minutes })}</Text>
          {job.drops.length > 1 && <Badge tone="navy" label={t('ride.drops', { n: job.drops.length })} />}
        </View>
      </Row>
      {stop(Store, job.pickup.name, `${job.pickup.estate} · ${job.pickup.landmark}`, 'pickup')}
      {job.drops.map((d) =>
        stop(
          MapPin,
          d.estate,
          [d.house, d.building, d.street, d.landmark].filter(Boolean).join(', '),
          d.orderId,
        ),
      )}
      {job.cash > 0 && (
        <View style={{ alignSelf: 'flex-start' }}>
          <Badge tone="orange" label={t('ride.collect', { amount: formatMoney(job.cash) })} />
        </View>
      )}
      {children}
    </Card>
  );
}

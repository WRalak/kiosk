import { formatKsh } from '@kiosk/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { MapPin } from '@/components/icons';
import { View } from 'react-native';
import { OnlineCard } from '@/components/online';
import { Bones, Loaded } from '@/components/states';
import { TrackMap } from '@/components/track';
import { Button, Card, Picture, Row, Screen, Stat, Text, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { avatars } from '@/lib/art';
import { useTracking } from '@/lib/live';
import { useRoleKey } from '@/lib/query';
import { useJobs, useRider } from '@/lib/work';
import { useSession } from '@/stores/session';

export default function RiderHome() {
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey();
  const me = useSession((s) => s.me);
  const rider = useRider();
  const jobs = useJobs();
  const active = jobs.data?.active;
  const drop = active?.drops.find((d) => d.status === 'waiting');
  const track = useTracking(drop?.orderId, Boolean(drop));
  const offers = jobs.data?.offers.length ?? 0;
  return (
    <Screen
      top={18}
      refresh={{
        busy: rider.isRefetching && !rider.isPending,
        go: () => void client.invalidateQueries({ queryKey: key() }),
      }}
    >
      <Loaded query={rider} bones={<Bones of="row" count={4} />}>
        {(r) => (
          <>
            <Row gap={12}>
              <Picture source={avatars.rider} size={48} round={24} />
              <View style={{ flex: 1 }}>
                <Text v="small">{[t(`vehicle.${r.vehicle}`), r.plate].filter(Boolean).join(' · ')}</Text>
                <Text v="h1">{t('ride.hi', { name: me?.name.split(' ')[0] ?? '' })}</Text>
              </View>
            </Row>
            <OnlineCard />
            <Row style={{ alignItems: 'stretch' }}>
              <Stat label={t('period.today')} value={formatKsh(r.earnedToday)} />
              <Stat label={t('ride.cash')} value={formatKsh(r.cashInHand)} />
            </Row>
            <Row style={{ alignItems: 'stretch' }}>
              <Stat label={t('ride.rating')} value={r.rating ? `★ ${r.rating.toFixed(1)}` : t('store.new')} />
              <Stat label={t('ride.onTime')} value={r.onTimePct === null ? '–' : `${r.onTimePct}%`} />
            </Row>
            {active && drop && (
              <Card>
                <Text v="h3">{t('ride.yours', { number: drop.number })}</Text>
                {track && track.stage !== 'none' && <TrackMap tracking={track} viewer="rider" />}
                <Button
                  kind="green"
                  label={t('ride.open')}
                  onPress={() => router.push(`/rider/job/${active.id}`)}
                />
              </Card>
            )}
            {!active && offers > 0 && r.status === 'online' && (
              <Button
                kind="green"
                label={offers === 1 ? t('ride.oneJob') : t('ride.nJobs', { n: offers })}
                onPress={() => router.navigate('/rider/jobs')}
              />
            )}
            {r.busy.length > 0 && <Tip icon={MapPin}>{t('ride.busy', { places: r.busy.join(', ') })}</Tip>}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

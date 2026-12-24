import { formatMoney } from '@kiosk/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { MapPin, Shield } from '@kiosk/ui/icons';
import { View } from 'react-native';
import { OnlineCard } from '@/components/online';
import { Bones, Loaded } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import { Button, Card, colors, Hero, IconButton, Picture, Row, Screen, Stat, Text, Tip } from '@kiosk/ui';
import { t } from '@/i18n';
import { avatars } from '@kiosk/ui/brand';
import { useTracking } from '@kiosk/api-client/live';
import { useJobs, useRider } from '@/lib/work';
import { useSession } from '@kiosk/authentication';

export default function RiderHome() {
  const router = useRouter();
  const client = useQueryClient();
  const me = useSession((s) => s.me);
  const rider = useRider();
  const jobs = useJobs();
  const active = jobs.data?.active;
  const drop = active?.drops.find((d) => d.status === 'waiting');
  const track = useTracking(drop?.orderId, Boolean(drop));
  const offers = jobs.data?.offers.length ?? 0;
  return (
    <Screen
      top={0}
      dark={rider.data !== undefined}
      refresh={{
        busy: rider.isRefetching && !rider.isPending,
        go: () => void client.invalidateQueries({ queryKey: [] }),
      }}
    >
      <Loaded
        query={rider}
        bones={
          <View style={{ paddingTop: 18, gap: 12 }}>
            <Bones of="row" count={4} />
          </View>
        }
      >
        {(r) => (
          <>
            <Hero>
              <Row gap={12}>
                <View style={{ flex: 1 }}>
                  <Text v="small" color={colors.line}>
                    {[t(`vehicle.${r.vehicle}`), r.plate, r.estate].filter(Boolean).join(' · ')}
                  </Text>
                  <Text v="h2" color={colors.white}>
                    {t('ride.hi', { name: me?.name.split(' ')[0] ?? '' })}
                  </Text>
                </View>
                <IconButton
                  icon={Shield}
                  size={20}
                  label={t('safety.title')}
                  onPress={() => router.push('/safety')}
                />
              </Row>
              <Row style={{ alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <Text v="small" color={colors.line}>
                    {t('ride.hiLabel')}
                  </Text>
                  <Text v="display" color={colors.yellow}>
                    {formatMoney(r.earnedToday)}
                  </Text>
                </View>
                <Picture source={avatars.rider} size={72} round={36} />
              </Row>
              <OnlineCard />
            </Hero>
            <Row style={{ alignItems: 'stretch' }}>
              <Stat label={t('ride.cash')} value={formatMoney(r.cashInHand)} />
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
                  onPress={() => router.push(`/job/${active.id}`)}
                />
              </Card>
            )}
            {!active && offers > 0 && r.status === 'online' && (
              <Button
                kind="green"
                label={offers === 1 ? t('ride.oneJob') : t('ride.nJobs', { n: offers })}
                onPress={() => router.navigate('/jobs')}
              />
            )}
            {r.busy.length > 0 && <Tip icon={MapPin}>{t('ride.busy', { places: r.busy.join(', ') })}</Tip>}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

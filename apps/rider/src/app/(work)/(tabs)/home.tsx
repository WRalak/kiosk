import { AlertsCard } from '@kiosk/authentication/alerts';
import { useSession } from '@kiosk/authentication';
import { useTracking } from '@kiosk/api-client/live';
import { categoryColors } from '@kiosk/design-tokens';
import {
  Button,
  Card,
  colors,
  ErrorText,
  Heading,
  IconButton,
  Row,
  Screen,
  Sheet,
  Text,
  Tile,
  Tip,
} from '@kiosk/ui';
import { Dot } from '@kiosk/ui/category';
import { Banknote, CircleCheck, Clock, MapPin, Shield, ShoppingBag, Star } from '@kiosk/ui/icons';
import { Logo } from '@kiosk/ui/logo';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import { formatMoney } from '@kiosk/utilities';
import type { RiderJob } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { View } from 'react-native';
import { EarnedCard } from '@/components/earned';
import { OnlineCard } from '@/components/online';
import { t } from '@/i18n';
import { useAccept, useJobs, useRider } from '@/lib/work';

export default function RiderHome() {
  const router = useRouter();
  const [about, setAbout] = useState<'rating' | 'onTime' | null>(null);
  const client = useQueryClient();
  const me = useSession((s) => s.me);
  const rider = useRider();
  const jobs = useJobs();
  const active = jobs.data?.active;
  const drop = active?.drops.find((d) => d.status === 'waiting');
  const track = useTracking(drop?.orderId, Boolean(drop));
  const offers = jobs.data?.offers ?? [];
  const accept = useAccept();
  // The pages behind the other tabs are light, and want the clock dark.
  const showing = useIsFocused();
  return (
    <Screen
      head={{
        color: colors.greenFill,
        body: (
          <>
            {showing && <StatusBar style="light" />}
            <Row style={{ justifyContent: 'space-between' }}>
              <Logo size={40} bag={colors.warm} symbol={colors.greenFill} color={colors.white} />
              <IconButton
                icon={Shield}
                size={22}
                label={t('safety.title')}
                onPress={() => router.push('/safety')}
              />
            </Row>
            <OnlineCard name={me?.name ?? ''} />
            {rider.data && (
              <EarnedCard
                dark
                label={t('ride.hiLabel')}
                amount={rider.data.earnedToday}
                onPress={() => router.navigate('/earnings')}
              />
            )}
          </>
        ),
      }}
      refresh={{
        busy: rider.isRefetching && !rider.isPending,
        go: () => void client.invalidateQueries({ queryKey: [] }),
      }}
    >
      <Loaded
        query={rider}
        bones={
          <View style={{ gap: 12 }}>
            <Bones of="row" count={4} />
          </View>
        }
      >
        {(r) => (
          <>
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
            <Row gap={8} style={{ alignItems: 'stretch' }}>
              <Tile
                icon={CircleCheck}
                color={categoryColors.electronics}
                value={String(r.deliveredToday)}
                label={t('status.delivered')}
                onPress={() => router.navigate('/history')}
              />
              <Tile
                icon={Star}
                color={categoryColors.fashion}
                value={r.rating ? r.rating.toFixed(1) : t('store.new')}
                label={t('ride.rating')}
                onPress={() => setAbout('rating')}
              />
              <Tile
                icon={Clock}
                color={categoryColors.bakery}
                value={r.onTimePct === null ? '–' : `${r.onTimePct}%`}
                label={t('ride.onTime')}
                onPress={() => setAbout('onTime')}
              />
              <Tile
                icon={Banknote}
                color={colors.green}
                value={formatMoney(r.cashInHand)}
                label={t('ride.cashShort')}
                onPress={() => router.push('/cash')}
              />
            </Row>
            <AlertsCard />
            {!active && offers.length > 0 && r.status === 'online' && (
              <>
                <Heading
                  title={t('ride.available')}
                  count={offers.length}
                  onAll={() => router.navigate('/jobs')}
                />
                {accept.error && <ErrorText>{message(accept.error)}</ErrorText>}
                {offers.slice(0, 3).map((job) => (
                  <Offer
                    key={job.id}
                    job={job}
                    busy={accept.isPending && accept.variables === job.id}
                    disabled={accept.isPending}
                    onAccept={() => accept.mutate(job.id)}
                  />
                ))}
              </>
            )}
            {r.busy.length > 0 && <Tip icon={MapPin}>{t('ride.busy', { places: r.busy.join(', ') })}</Tip>}
          </>
        )}
      </Loaded>
      {about && (
        <Sheet open onClose={() => setAbout(null)} title={t(`ride.${about}`)}>
          <Text>{t(`ride.${about}About`)}</Text>
          <Button label={t('common.close')} onPress={() => setAbout(null)} />
        </Sheet>
      )}
    </Screen>
  );
}

/** Enough to decide on: where from, where to, how far, what it pays and the cash to take. */
function Offer({
  job,
  busy,
  disabled,
  onAccept,
}: {
  job: RiderJob;
  busy: boolean;
  disabled: boolean;
  onAccept: () => void;
}) {
  return (
    <Card>
      <Row gap={12}>
        <Dot icon={ShoppingBag} color={colors.orangeDeep} size={44} />
        <View style={{ flex: 1 }}>
          <Text v="strong">{job.pickup.name}</Text>
          <Text v="small">{[job.pickup.estate, ...job.drops.map((d) => d.estate)].join(' → ')}</Text>
          <Text v="small" bold color={colors.charcoal}>
            {`${job.distanceKm.toFixed(1)} km · ${formatMoney(job.earnings)}`}
          </Text>
          {job.cash > 0 && (
            <Text v="small" color={colors.orangeText}>
              {t('ride.collect', { amount: formatMoney(job.cash) })}
            </Text>
          )}
        </View>
        <Button
          kind="green"
          small
          label={t('ride.acceptOne')}
          busy={busy}
          disabled={disabled}
          onPress={onAccept}
        />
      </Row>
    </Card>
  );
}

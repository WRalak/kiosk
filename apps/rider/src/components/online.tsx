import { AskWhy } from '@kiosk/authentication/problems';
import { riderResponse } from '@kiosk/validation';
import * as Location from 'expo-location';
import { MapPin } from '@kiosk/ui/icons';
import { Fragment, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { whereAmI } from '@kiosk/utilities/location';
import { useAct } from '@kiosk/api-client/query';
import { useRider } from '@/lib/work';
import { useSharing } from '@/stores/sharing';
import { avatars } from '@kiosk/ui/brand';
import { message } from '@kiosk/ui/states';
import { Button, Card, colors, ErrorText, Picture, Row, Sheet, State, Text, Toggle } from '@kiosk/ui';

/**
 * The online switch. Before the phone asks for location, KIOSK says what it is for. With `name` it is the top of the
 * home page, with the rider's picture.
 */
export function OnlineCard({ name }: { name?: string }) {
  const rider = useRider().data;
  const sharing = useSharing();
  const [asking, setAsking] = useState(false);
  const go = useAct(
    async (how: 'offline' | 'online' | 'sharing') => {
      let location: { lng: number; lat: number } | undefined;
      if (how === 'sharing') {
        const found = await whereAmI().catch(() => ({ problem: 'far' as const }));
        sharing.set(!('problem' in found && found.problem === 'denied'));
        if ('at' in found) location = found.at;
      } else sharing.set(false);
      return api('POST', '/v1/rider/status', riderResponse, {
        status: how === 'offline' ? 'offline' : 'online',
        ...(location && { location }),
      });
    },
    ['rider', 'jobs'],
    () => setAsking(false),
  );
  if (!rider) return null;
  const on = rider.status !== 'offline';
  const riding = rider.status === 'on_delivery';
  // On the home page it stands on green, so all of it goes on a white card.
  const Box = name ? Card : Fragment;
  if (rider.suspended)
    return (
      <Box>
        {name && (
          <Row gap={12}>
            <Picture source={avatars.rider} size={56} round={28} />
            <Text v="h2" style={{ flex: 1 }}>
              {name}
            </Text>
          </Row>
        )}
        <Card tint={colors.redTint}>
          <Text v="strong">{t('ride.suspended')}</Text>
          <Text v="small" color={colors.charcoal}>
            {t('ride.suspendedBody')}
          </Text>
          <AskWhy />
        </Card>
      </Box>
    );
  const flip = async (next: boolean) => {
    go.reset();
    if (!next) return go.mutate('offline');
    const { granted } = await Location.getForegroundPermissionsAsync().catch(() => ({ granted: false }));
    if (granted) go.mutate('sharing');
    else setAsking(true);
  };
  const says = t(riding ? 'ride.onDelivery' : on ? 'ride.online' : 'ride.offline');
  const note = t(
    riding
      ? 'ride.onDeliveryNote'
      : on
        ? sharing.on
          ? 'ride.onlineNote'
          : 'ride.onlineNoLocation'
        : 'ride.offlineNote',
    { estate: rider.estate },
  );
  const toggle = (
    <Toggle
      on={go.isPending ? go.variables !== 'offline' : on}
      label={t('ride.online')}
      disabled={go.isPending || riding}
      onChange={(next) => void flip(next)}
    />
  );
  return (
    <Box>
      {name ? (
        <View style={{ gap: 8 }}>
          <Row gap={12}>
            <Picture source={avatars.rider} size={56} round={28} />
            <View style={{ flex: 1 }}>
              <Text v="h2" numberOfLines={2}>
                {name}
              </Text>
              <State on={on} label={says} />
            </View>
            {toggle}
          </Row>
          <Text v="small">{note}</Text>
        </View>
      ) : (
        <Card tint={on ? colors.greenTint : colors.sand}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text v="title">{says}</Text>
              <Text v="tiny" color={colors.charcoal}>
                {note}
              </Text>
            </View>
            {toggle}
          </Row>
        </Card>
      )}
      {on && sharing.on && sharing.stuck && (
        <Text v="small" accessibilityRole="alert" color={colors.orangeText}>
          {t('ride.stuck')}
        </Text>
      )}
      {on && sharing.on && sharing.fake && (
        <Text v="small" accessibilityRole="alert" color={colors.orangeText}>
          {t('ride.fake')}
        </Text>
      )}
      {on && riding && !sharing.on && <Text v="small">{t('ride.notShared')}</Text>}
      {go.error && !asking && <ErrorText>{message(go.error)}</ErrorText>}
      <Sheet open={asking} onClose={() => setAsking(false)} title={t('ride.shareTitle')}>
        <MapPin size={28} color={colors.green} />
        <Text color={colors.charcoal}>{t('ride.shareBody')}</Text>
        <Text v="small">{t('ride.shareNext', { estate: rider.estate })}</Text>
        {go.error && <ErrorText>{message(go.error)}</ErrorText>}
        <Button
          kind="green"
          label={t('common.continue')}
          busy={go.isPending && go.variables === 'sharing'}
          disabled={go.isPending}
          onPress={() => go.mutate('sharing')}
        />
        <Button
          kind="quiet"
          label={t('ride.without')}
          busy={go.isPending && go.variables === 'online'}
          disabled={go.isPending}
          onPress={() => go.mutate('online')}
        />
      </Sheet>
    </Box>
  );
}

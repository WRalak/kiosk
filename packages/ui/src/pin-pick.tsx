import { zoneAt, useMarket } from '@kiosk/api-client/market';
import { distanceKm } from '@kiosk/utilities';
import { whereAmI } from '@kiosk/utilities/location';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, colors, ErrorText, IconButton, Row, Text } from '.';
import { t } from './i18n';
import { MapPin, Minus, Navigation, Plus } from './icons';
import { PlaceMap } from './map';
import type { Point } from './sketch';
import { message } from './states';

const HEIGHT = 240;
const [FAR, CLOSE] = [1500, 24_000];
/** Marks one place on a map: where the phone is now, or by moving the map under the pin. */
export function PinPick({
  value,
  estate,
  onPick,
  error,
}: {
  value: Point | undefined;
  /** Where the map starts before anything is marked. */
  estate: string | undefined;
  onPick: (at: Point) => void;
  error?: string | undefined;
}) {
  const { zones } = useMarket();
  const [scale, setScale] = useState(9000);
  const start = value ?? (estate ? zoneAt(estate) : undefined) ?? zones[0];
  const find = useMutation({
    mutationFn: async () => {
      const found = await whereAmI();
      if ('problem' in found)
        throw new Error(t(found.problem === 'denied' ? 'pinPick.denied' : 'pinPick.far'));
      onPick(found.at);
    },
  });
  if (!start) return null;
  // Said in words too: a drawn map shows estates, not streets.
  const near =
    value &&
    zones
      .map((z) => ({ estate: z.estate, km: distanceKm([value.lng, value.lat], [z.lng, z.lat]) }))
      .sort((a, b) => a.km - b.km)[0];
  const zoom = (by: number) => setScale((s) => Math.min(CLOSE, Math.max(FAR, s * by)));
  return (
    <View style={{ gap: 8 }}>
      <Text v="label">{t('pinPick.title')}</Text>
      <View
        accessible
        accessibilityLabel={t(value ? 'pinPick.marked' : 'pinPick.how')}
        style={{
          borderRadius: 18,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor: error ? colors.red : colors.line,
        }}
      >
        <PlaceMap at={start} onMove={onPick} names={zones} height={HEIGHT} scale={scale} />
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, top: HEIGHT / 2 - 34, alignItems: 'center' }}
        >
          <MapPin size={36} color={colors.charcoal} fill={value ? colors.yellow : colors.white} />
        </View>
      </View>
      <Row>
        <Button
          small
          kind="outline"
          icon={Navigation}
          style={{ flex: 1 }}
          label={t('pinPick.here')}
          busy={find.isPending}
          onPress={() => find.mutate()}
        />
        <IconButton icon={Minus} label={t('pinPick.out')} onPress={() => zoom(0.6)} />
        <IconButton icon={Plus} label={t('pinPick.in')} onPress={() => zoom(1.7)} />
      </Row>
      {find.error || error ? (
        <ErrorText>{find.error ? message(find.error) : error}</ErrorText>
      ) : (
        <Text v="tiny" color={value ? colors.greenDark : undefined}>
          {value && near
            ? t('pinPick.near', { km: near.km.toFixed(1), estate: near.estate })
            : t('pinPick.how')}
        </Text>
      )}
    </View>
  );
}

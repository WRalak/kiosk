import type { Role } from '@kiosk/shared-types';
import type { Tracking } from '@kiosk/validation';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { stageText } from '@/lib/stage';
import { RouteMap } from './map';
import type { Point } from './sketch';
import { useReducedMotion } from './states';
import { Bar, colors, Text } from './ui';

const GLIDE = 4_500;

/** Moves smoothly from one position to the next, or jumps if the phone asks for less motion. */
export function useGlide(to: Point | null): Point | null {
  const still = useReducedMotion();
  const [at, setAt] = useState(to);
  const now = useRef(to);
  const lng = to?.lng;
  const lat = to?.lat;
  useEffect(() => {
    const put = (p: Point | null) => {
      now.current = p;
      setAt(p);
    };
    const from = now.current;
    const goal = lng === undefined || lat === undefined ? null : { lng, lat };
    let frame = 0;
    const start = Date.now();
    const step = () => {
      const part = !from || !goal || still ? 1 : Math.min(1, (Date.now() - start) / GLIDE);
      put(
        goal && from
          ? { lng: from.lng + (goal.lng - from.lng) * part, lat: from.lat + (goal.lat - from.lat) * part }
          : goal,
      );
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [lng, lat, still]);
  return at;
}

export function TrackMap({ tracking: track, viewer }: { tracking: Tracking; viewer: Role }) {
  const rider = useGlide(track.rider);
  const collected = track.stage === 'on_the_way' || track.stage === 'arrived';
  const tag = track.simulated ? 'live.simulated' : track.live ? 'live.live' : 'live.waiting';
  const text = stageText(track, viewer);
  return (
    <View style={{ gap: 8 }}>
      <View
        accessible
        accessibilityLabel={`${t(tag)}. ${text}. ${track.etaMinutes ? t('track.eta', { n: track.etaMinutes }) : ''}`}
        style={{ borderRadius: 18, overflow: 'hidden' }}
      >
        <RouteMap pickup={track.pickup} drop={track.drop} rider={rider} collected={collected} height={200} />
        <View
          style={{
            position: 'absolute',
            left: 10,
            top: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            minHeight: 28,
            borderRadius: 14,
            backgroundColor: colors.white,
          }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: track.live ? colors.red : colors.muted,
            }}
          />
          <Text v="tiny" bold color={colors.charcoal}>
            {t(tag)}
          </Text>
        </View>
        {track.etaMinutes !== null && track.etaMinutes > 0 && (
          <View
            style={{
              position: 'absolute',
              right: 10,
              bottom: 10,
              paddingHorizontal: 12,
              minHeight: 30,
              justifyContent: 'center',
              borderRadius: 15,
              backgroundColor: colors.charcoal,
            }}
          >
            <Text v="tiny" bold color={colors.white}>
              {t('track.eta', { n: track.etaMinutes })}
            </Text>
          </View>
        )}
      </View>
      <Text v="strong" accessibilityLiveRegion="polite">
        {text}
      </Text>
      {collected && <Bar fraction={track.progress} />}
    </View>
  );
}

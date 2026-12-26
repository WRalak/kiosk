import type { UseQueryResult } from '@tanstack/react-query';
import { CircleAlert, WifiOff, type LucideIcon } from './icons';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, View, type DimensionValue } from 'react-native';
import { t } from './i18n';
import { ApiError, OfflineError, SlowError } from '@kiosk/api-client';
import { router } from 'expo-router';
import { Button, colors, Text } from '.';

/** Reads the message out of any error, in words for the person using the app. */
export const message = (error: unknown): string =>
  error instanceof SlowError
    ? t('common.slow')
    : error instanceof OfflineError
      ? t('common.offline')
      : error instanceof Error && error.name !== 'ZodError' && error.name !== '$ZodError'
        ? error.message
        : t('common.error');

export function Notice({
  icon: Icon,
  title,
  body,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: { label: string; go: () => void };
  children?: ReactNode;
}) {
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 8 }}>
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 24,
          backgroundColor: colors.sand,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon size={32} color={colors.charcoal} />
      </View>
      <Text v="h3" center>
        {title}
      </Text>
      {body && <Text center>{body}</Text>}
      {action && <Button small kind="outline" label={action.label} onPress={action.go} />}
      {children}
    </View>
  );
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => subscription.remove();
  }, []);
  return reduced;
}

export function Bone({
  height,
  width = '100%',
  round = 12,
}: {
  height: number;
  width?: DimensionValue;
  round?: number;
}) {
  const still = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (still) return;
    const step = (toValue: number) =>
      Animated.timing(fade, { toValue, duration: 700, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(0.45), step(1)]));
    loop.start();
    return () => loop.stop();
  }, [fade, still]);
  return (
    <Animated.View
      style={{ height, width, borderRadius: round, backgroundColor: colors.sand, opacity: fade }}
    />
  );
}
export const Bones = ({ of, count = 3 }: { of: 'shop' | 'row' | 'tile'; count?: number }) => (
  <View
    accessibilityLabel={t('common.loading')}
    style={of === 'tile' ? { flexDirection: 'row', flexWrap: 'wrap', gap: 10 } : { gap: 14 }}
  >
    {Array.from({ length: count }, (_, i) =>
      of === 'shop' ? (
        <View key={i} style={{ gap: 8 }}>
          <Bone height={150} round={18} />
          <Bone height={18} width="60%" />
          <Bone height={14} width="40%" />
        </View>
      ) : of === 'row' ? (
        <Bone key={i} height={76} round={18} />
      ) : (
        <Bone key={i} height={180} width="48%" round={18} />
      ),
    )}
  </View>
);

type Listed<T> = Parameters<typeof Loaded<T>>[0]['query'];
/** The rows to show, or none while the answer on hand is to an earlier question. */
export const rowsOf = <T, R>(query: Listed<T>, pick: (data: T) => R[]): R[] =>
  query.data === undefined || (query.isPlaceholderData && query.fetchStatus === 'paused')
    ? []
    : pick(query.data);
/** What a list shows when it has no rows. */
export const NoRows = <T,>({
  query,
  bones,
  none,
}: {
  query: Listed<T>;
  bones: ReactNode;
  none: ReactNode;
}) => (
  <Loaded query={query} bones={bones}>
    {() => none}
  </Loaded>
);

/** One place for the four states every list has: loading, offline, failed and empty. */
export function Loaded<T>({
  query,
  bones,
  isEmpty,
  empty,
  children,
}: {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'fetchStatus' | 'refetch' | 'isPlaceholderData'>;
  bones: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const { data, error, fetchStatus } = query;
  // Offline, the last search's results say nothing about this one.
  const stale = query.isPlaceholderData && fetchStatus === 'paused';
  if (data !== undefined && !stale) return <>{isEmpty?.(data) ? empty : children(data)}</>;
  const retry = { label: t('common.retry'), go: () => void query.refetch() };
  if (fetchStatus === 'paused' || (error instanceof OfflineError && fetchStatus === 'idle'))
    return (
      <Notice
        icon={WifiOff}
        title={t(error instanceof SlowError ? 'common.slowTitle' : 'common.offline')}
        body={t(error instanceof SlowError ? 'common.slow' : 'common.offlineBody')}
        action={retry}
      />
    );
  if (error && fetchStatus === 'idle')
    return error instanceof ApiError && error.code === 'ACCOUNT_RESTRICTED' ? (
      <Notice
        icon={CircleAlert}
        title={t('held.limits')}
        body={message(error)}
        action={{ label: t('held.why'), go: () => router.push('/problems') }}
      />
    ) : (
      <Notice icon={CircleAlert} title={t('common.error')} body={message(error)} action={retry} />
    );
  return <>{bones}</>;
}

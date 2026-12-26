import { APP } from '@kiosk/api-client/config';
import { api } from '@kiosk/api-client';
import { roleColors } from '@kiosk/design-tokens';
import { Button, Card, Row, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Bell } from '@kiosk/ui/icons';
import { meResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Vibration, View } from 'react-native';
import { useSession } from '.';
import { askForPush, ORDERS, prepareChannel, pushSupported, selfRinging } from './push';
import { AGAIN_MS, nextRing, QUIET } from './ring-rules';

const NOTICE = 'waiting';
/** Long enough to feel in a pocket. */
const BUZZ = [0, 600, 250, 600, 250, 600];

async function ring(title: string, body: string, path: string) {
  // Needs no permission, and works while the phone is on silent.
  Vibration.vibrate(BUZZ);
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await prepareChannel();
  await Notifications.scheduleNotificationAsync({
    // The same name each time, so the newest takes the place of the last one.
    identifier: NOTICE,
    content: { title, body, sound: 'default', data: { path, own: true } },
    trigger: Platform.OS === 'android' ? { channelId: ORDERS } : null,
  });
}
const hush = () => {
  Vibration.cancel();
  void Notifications.dismissNotificationAsync(NOTICE).catch(() => {});
};

/**
 * Rings and vibrates while work is waiting for an answer, on every page of the app. With the app closed, only a
 * notification from the server can do it. `ids` are what is waiting; `path` is the page to open.
 */
export function useRing(ids: readonly string[], say: { title: string; body: string; path: string }): void {
  const state = useRef(QUIET);
  const latest = useRef({ ids, say });
  const key = ids.join();
  useEffect(() => {
    latest.current = { ids, say };
  });
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const look = () => {
      const now = latest.current;
      const [due, next] = nextRing(state.current, now.ids, Date.now());
      state.current = next;
      if (due) void ring(now.say.title, now.say.body, `/${APP}${now.say.path}`).catch(() => {});
    };
    look();
    if (!key) return hush();
    const timer = setInterval(look, AGAIN_MS);
    return () => clearInterval(timer);
  }, [key]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    selfRinging.on = true;
    return () => {
      selfRinging.on = false;
      hush();
    };
  }, []);
}

/** Asks for what the sound needs, saying why first. Gone once the phone allows it. */
export function AlertsCard() {
  const { setMe } = useSession();
  const [allowed, setAllowed] = useState<{ granted: boolean; canAskAgain: boolean } | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const look = () => void Notifications.getPermissionsAsync().then(setAllowed, () => {});
    look();
    const watch = AppState.addEventListener('change', (now) => now === 'active' && look());
    return () => watch.remove();
  }, []);
  const turnOn = useMutation({
    mutationFn: async () => {
      if (!allowed?.canAskAgain) return Linking.openSettings();
      await prepareChannel();
      const next = await Notifications.requestPermissionsAsync();
      setAllowed(next);
      if (!next.granted || !pushSupported) return;
      const token = await askForPush();
      if (token) setMe(await api('PUT', '/v1/me/push', meResponse, { token }));
    },
  });
  if (!allowed || allowed.granted) return null;
  return (
    <Card>
      <Row>
        <Bell size={24} />
        <View style={{ flex: 1 }}>
          <Text v="strong">{t('ring.title')}</Text>
          <Text v="small">{t('ring.body')}</Text>
        </View>
      </Row>
      <Button
        small
        kind={roleColors[APP].button}
        label={t(allowed.canAskAgain ? 'push.turnOn' : 'ring.settings')}
        busy={turnOn.isPending}
        onPress={() => turnOn.mutate()}
      />
    </Card>
  );
}

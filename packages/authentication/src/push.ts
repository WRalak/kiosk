import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { APP } from '@kiosk/api-client/config';
import { t } from '@kiosk/ui/i18n';
import { useSession } from '.';
import { pushTarget } from './push-target';

/** Expo Go on Android can't receive them, and stops with an error when asked to. */
export const pushSupported = Device.isDevice && !(Platform.OS === 'android' && isRunningInExpoGo());

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Asks the phone for permission, then for this phone's address. Null if the person says no. */
export async function askForPush(): Promise<string | null> {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('orders', {
      name: t('push.channel'),
      importance: Notifications.AndroidImportance.HIGH,
    });
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return null;
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/** Opens the screen a notification is about. */
export function usePushTaps(): void {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const target = pushTarget(APP, response?.notification.request.content.data?.path);
    if (!signedIn || !target) return;
    void Notifications.clearLastNotificationResponseAsync();
    router.navigate(target as Href);
  }, [response, router, signedIn]);
}

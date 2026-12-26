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
import { isWork, pushTarget } from './push-target';

/** Expo Go on Android can't receive them, and stops with an error when asked to. */
export const pushSupported = Device.isDevice && !(Platform.OS === 'android' && isRunningInExpoGo());

/** The one the server names too. Android keeps what a channel was first made with, so it must be right the first time. */
export const ORDERS = 'orders';
export const prepareChannel = async () => {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ORDERS, {
    name: t('push.channel'),
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 600, 250, 600, 250, 600],
  });
};

/** Whether the open app is ringing for new work by itself. */
export const selfRinging = { on: false };

Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    // The app rings for this itself while it is open. Twice for one order would sound like two.
    const twice = selfRinging.on && !request.content.data?.own && isWork(request.content.data?.path);
    return {
      shouldShowBanner: !twice,
      shouldShowList: !twice,
      shouldPlaySound: !twice,
      shouldSetBadge: false,
    };
  },
});

/** Asks the phone for permission, then for this phone's address. Null if the person says no. */
export async function askForPush(): Promise<string | null> {
  await prepareChannel();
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

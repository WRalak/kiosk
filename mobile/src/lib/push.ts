import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { t } from '@/i18n';
import { useSession } from '@/stores/session';
import { switchRole } from './go';

export const pushSupported = Device.isDevice;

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
    await Notifications.setNotificationChannelAsync('default', {
      name: t('push.channel'),
      importance: Notifications.AndroidImportance.HIGH,
    });
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return null;
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/** Opens the screen a notification is about, in the role it belongs to. */
export function usePushTaps(): void {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const path = response?.notification.request.content.data?.path;
    const role = typeof path === 'string' && /^\/(customer|business|rider)(\/|$)/.exec(path)?.[1];
    if (!signedIn || !role) return;
    void Notifications.clearLastNotificationResponseAsync();
    const open = async () => {
      const active = useSession.getState().me?.activeRole;
      if (active !== role) await switchRole(role as 'customer' | 'business' | 'rider');
      router.navigate(path as Href);
    };
    // If the role has been closed since, the app simply opens where it was.
    void open().catch(() => {});
  }, [response, router, signedIn]);
}

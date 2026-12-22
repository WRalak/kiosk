import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { meResponse } from '@kiosk/shared';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { type ErrorBoundaryProps, Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleAlert } from 'lucide-react-native';
import { Notice } from '@/components/states';
import { colors, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api, session } from '@/lib/api';
import { reportCrash, watchForCrashes } from '@/lib/crash';
import { usePushTaps } from '@/lib/push';
import { leave, queryClient } from '@/lib/query';
import { useRole, useSession } from '@/stores/session';

void SplashScreen.preventAutoHideAsync();
watchForCrashes();
session.expired = () => {
  void leave().then(() => useSession.getState().set({ browsing: true }));
};

function OfflineBar() {
  const insets = useSafeAreaInsets();
  const online = useSyncExternalStore(
    (change) => onlineManager.subscribe(change),
    () => onlineManager.isOnline(),
    () => true,
  );
  if (online) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: colors.charcoal, paddingTop: insets.top + 6, paddingBottom: 6 }}
    >
      <Text v="tiny" center color={colors.white}>
        {t('common.offlineBar')}
      </Text>
    </View>
  );
}

/** Keeps the account up to date and remembers the last main screen of each role. */
function Keeper() {
  const { signedIn, setMe, remember } = useSession();
  const role = useRole();
  const path = usePathname();
  usePushTaps();
  useEffect(() => {
    // Offline is fine here: the last known account is shown until the next start.
    if (signedIn) api('GET', '/v1/me', meResponse).then(setMe, () => {});
  }, [signedIn, setMe]);
  useEffect(() => {
    if (signedIn && path.split('/').length === 3 && path.startsWith(`/${role}/`)) remember(role, path);
  }, [signedIn, path, role, remember]);
  return null;
}

/** Shown instead of a blank screen when a screen breaks. The basket and sign-in are kept. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const path = usePathname();
  useEffect(() => {
    void SplashScreen.hideAsync();
    reportCrash(error, path);
  }, [error, path]);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.cream }}>
      <Notice
        icon={CircleAlert}
        title={t('crash.title')}
        body={t('crash.body')}
        action={{ label: t('common.retry'), go: () => void retry() }}
      />
    </View>
  );
}

export default function RootLayout() {
  const [fontsReady, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const { ready, load } = useSession();
  const go = ready && (fontsReady || fontError !== null);
  useEffect(() => {
    // Saved details first, then the token, so nothing overwrites a signed-out state.
    const start = () => void load();
    if (useSession.persist.hasHydrated()) start();
    else return useSession.persist.onFinishHydration(start);
  }, [load]);
  useEffect(() => {
    if (go) void SplashScreen.hideAsync();
  }, [go]);
  if (!go) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <Keeper />
        <OfflineBar />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

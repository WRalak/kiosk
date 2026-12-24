import { meResponse } from '@kiosk/validation';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { type ErrorBoundaryProps, Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleAlert } from '@/components/icons';
import { Notice } from '@/components/states';
import { colors, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api, reach, session } from '@/lib/api';
import { reportCrash, watchForCrashes } from '@/lib/crash';
import { usePushTaps } from '@/lib/push';
import { leave, queryClient } from '@/lib/query';
import { watchHealth } from '@/lib/health';
import { keepSaving, restore } from '@/lib/saved';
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
  const reached = useSyncExternalStore(reach.watch, reach.ok, reach.ok);
  const lost = online && !reached;
  useEffect(() => {
    if (!lost) return;
    // What failed is asked for again, so the bar goes and the page is right without anyone pulling to refresh.
    const timer = setInterval(() => {
      if (focusManager.isFocused())
        void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });
    }, 30_000);
    return () => clearInterval(timer);
  }, [lost]);
  if (online && reached) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: colors.charcoal, paddingTop: insets.top + 6, paddingBottom: 6 }}
    >
      <StatusBar style="light" />
      <Text v="tiny" center color={colors.white}>
        {t(lost ? 'common.unreachableBar' : 'common.offlineBar')}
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
    'Satoshi-Regular': require('../../assets/fonts/Satoshi-Regular.otf') as number,
    'Satoshi-Medium': require('../../assets/fonts/Satoshi-Medium.otf') as number,
    'Satoshi-Bold': require('../../assets/fonts/Satoshi-Bold.otf') as number,
    'Satoshi-Black': require('../../assets/fonts/Satoshi-Black.otf') as number,
  });
  const { ready, load } = useSession();
  const go = ready && (fontsReady || fontError !== null);
  useEffect(() => {
    // Saved details first, then the token, so nothing overwrites a signed-out state.
    const start = () =>
      void restore(queryClient).then(() => {
        keepSaving(queryClient);
        return load();
      });
    if (useSession.persist.hasHydrated()) start();
    else return useSession.persist.onFinishHydration(start);
  }, [load]);
  useEffect(() => {
    if (!go) return;
    void SplashScreen.hideAsync();
    void watchHealth();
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

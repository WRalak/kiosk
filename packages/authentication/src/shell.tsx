import { isRunningInExpoGo } from 'expo';
import { APP } from '@kiosk/api-client/config';
import { roleColors } from '@kiosk/design-tokens';
import { Logo } from '@kiosk/ui/logo';
import { meResponse } from '@kiosk/validation';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { fonts } from '@kiosk/design-tokens/fonts';
import { useFonts } from 'expo-font';
import { type ErrorBoundaryProps, Stack, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, Text as SystemText, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleAlert } from '@kiosk/ui/icons';
import { Notice } from '@kiosk/ui/states';
import { colors, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { api, reach, session } from '@kiosk/api-client';
import { reportCrash, watchForCrashes } from '@kiosk/api-client/crash';
import { usePushTaps } from './push';
import { queryClient } from '@kiosk/api-client/query';
import { watchHealth } from '@kiosk/api-client/health';
import { keepSaving, restore } from '@kiosk/api-client/saved';
import { useSettings } from '@kiosk/api-client/settings';
import { leave, useSession } from '.';
import { tourSeen, useTourSeen } from './tour';

void SplashScreen.preventAutoHideAsync();
watchForCrashes();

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

/** Keeps the account up to date, so an approval or a closed role shows the next time the app is opened. */
function Keeper() {
  const { signedIn, setMe } = useSession();
  usePushTaps();
  useEffect(() => {
    if (!signedIn) return;
    // They know the app, even if they came in past the first pages.
    tourSeen();
    // Offline is fine here: the last known account is shown until the next time.
    const ask = () => api('GET', '/v1/me', meResponse).then(setMe, () => {});
    void ask();
    const watch = AppState.addEventListener('change', (state) => state === 'active' && void ask());
    return () => watch.remove();
  }, [signedIn, setMe]);
  return null;
}

/** Where leaving the app is what Back should do. */
const FRONT = ['/', '/home', '/onboarding'];
/**
 * A page opened from a notification or a link has nothing behind it. Android's Back would close the app there, so it
 * goes to the front page first, as the arrow on the page does.
 */
function Back() {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const watch = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack() || FRONT.includes(path)) return false;
      router.replace('/');
      return true;
    });
    return () => watch.remove();
  }, [router, path]);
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

/** The logo on the app's own colour, as on its splash. */
const ON_COLOUR = {
  customer: { bag: colors.warm, symbol: colors.orangeDeep },
  business: {},
  rider: { bag: colors.warm, symbol: colors.greenFill, color: colors.white },
};

/** Longer than any phone takes. While developing, fonts come over Wi-Fi and may never arrive. */
const PATIENCE = 3_000;

/** Expo Go never shows an app's own splash, so this page is it there. Long enough to be seen. */
const FIRST_LOOK = isRunningInExpoGo() ? 1_200 : 0;

/** Looks like the splash, which it is under, so nothing jumps when that goes. In the phone's own letters. */
function Starting({ waitingFor }: { waitingFor: string | null }) {
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 28,
        backgroundColor: roleColors[APP].background,
      }}
    >
      <StatusBar style="dark" />
      <Logo size={84} {...ON_COLOUR[APP]} />
      <ActivityIndicator size="large" color={roleColors[APP].text} accessibilityLabel={t('common.loading')} />
      {waitingFor && (
        <SystemText
          style={{ fontSize: 16, color: roleColors[APP].text }}
        >{`Waiting for ${waitingFor}`}</SystemText>
      )}
    </View>
  );
}

/**
 * What each app starts with: fonts, saved data, the sign-in, notifications and the connection bar. The pages
 * themselves belong to the app. `onExpired` runs after the server has ended the sign-in.
 */
export function AppShell({ onExpired }: { onExpired?: () => void }) {
  const [fontsReady, fontError] = useFonts(fonts);
  const { ready, load } = useSession();
  useEffect(() => {
    session.expired = () => void leave().then(onExpired);
  }, [onExpired]);
  const language = useSettings((s) => s.language);
  const settled = useSyncExternalStore(
    (change) => {
      const off = [useSettings, useTourSeen].map((store) => store.persist.onFinishHydration(change));
      return () => off.forEach((stop) => stop());
    },
    () => useSettings.persist.hasHydrated() && useTourSeen.persist.hasHydrated(),
    () => true,
  );
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  // The app is worth more than its letters: late fonts are left out and the phone's own are used.
  const [seen, setSeen] = useState(FIRST_LOOK === 0);
  useEffect(() => {
    const timer = setTimeout(() => setSeen(true), FIRST_LOOK);
    return () => clearTimeout(timer);
  }, []);
  const go = seen && ready && settled && (fontsReady || fontError !== null || late);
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
    if (go || late) void SplashScreen.hideAsync();
  }, [go, late]);
  // On its own, so it runs once: a second look finds the note of this very start and takes it for a crash.
  useEffect(() => {
    if (go) void watchHealth();
  }, [go]);
  if (!go)
    return <Starting waitingFor={__DEV__ && late ? (settled ? 'the sign-in' : 'the settings') : null} />;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <Keeper />
        <Back />
        <OfflineBar />
        {/* A new language draws every page again, on the page it was. */}
        <Stack
          key={language}
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }}
        />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

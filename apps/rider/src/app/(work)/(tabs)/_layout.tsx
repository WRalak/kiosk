import { Tabs } from 'expo-router/js-tabs';
import { Briefcase, History, House, User, Wallet } from '@kiosk/ui/icons';
import { t } from '@/i18n';
import { tabBar } from '@kiosk/ui/tabs';
import { colors } from '@kiosk/ui';

const TabBar = tabBar('rider', () => ({
  home: { icon: House, label: t('tab.home') },
  jobs: { icon: Briefcase, label: t('tab.jobs') },
  earnings: { icon: Wallet, label: t('tab.earnings') },
  history: { icon: History, label: t('tab.history') },
  account: { icon: User, label: t('tab.account') },
}));

export default function RiderTabs() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="jobs" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

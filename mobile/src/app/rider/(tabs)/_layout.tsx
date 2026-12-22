import { Tabs } from 'expo-router/js-tabs';
import { Briefcase, History, House, User, Wallet } from 'lucide-react-native';
import { tabBar } from '@/components/tabs';
import { colors } from '@/components/ui';

const TabBar = tabBar('rider', {
  index: { icon: House, label: 'tab.home' },
  jobs: { icon: Briefcase, label: 'tab.jobs' },
  earnings: { icon: Wallet, label: 'tab.earnings' },
  history: { icon: History, label: 'tab.history' },
  account: { icon: User, label: 'tab.account' },
});

export default function RiderTabs() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="jobs" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

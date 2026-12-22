import { Tabs } from 'expo-router/js-tabs';
import { Heart, House, ReceiptText, Search, User } from 'lucide-react-native';
import { tabBar } from '@/components/tabs';
import { colors } from '@/components/ui';

const TabBar = tabBar('customer', {
  home: { icon: House, label: 'tab.home' },
  explore: { icon: Search, label: 'tab.explore' },
  orders: { icon: ReceiptText, label: 'tab.orders' },
  favourites: { icon: Heart, label: 'tab.favourites' },
  account: { icon: User, label: 'tab.account' },
});

export default function CustomerTabs() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="favourites" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

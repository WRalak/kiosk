import { Tabs } from 'expo-router/js-tabs';
import { House, Package, ReceiptText, TrendingUp, User } from 'lucide-react-native';
import { tabBar } from '@/components/tabs';
import { colors } from '@/components/ui';

const TabBar = tabBar('business', {
  index: { icon: House, label: 'tab.home' },
  orders: { icon: ReceiptText, label: 'tab.orders' },
  products: { icon: Package, label: 'tab.products' },
  sales: { icon: TrendingUp, label: 'tab.sales' },
  account: { icon: User, label: 'tab.account' },
});

export default function BusinessTabs() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="products" />
      <Tabs.Screen name="sales" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

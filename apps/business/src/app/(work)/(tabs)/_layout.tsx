import { Tabs } from 'expo-router/js-tabs';
import { House, Package, ReceiptText, TrendingUp, User } from '@kiosk/ui/icons';
import { t } from '@/i18n';
import { tabBar } from '@kiosk/ui/tabs';
import { colors } from '@kiosk/ui';

const TabBar = tabBar('business', () => ({
  home: { icon: House, label: t('tab.home') },
  orders: { icon: ReceiptText, label: t('tab.orders') },
  products: { icon: Package, label: t('tab.products') },
  sales: { icon: TrendingUp, label: t('tab.sales') },
  account: { icon: User, label: t('tab.account') },
}));

export default function BusinessTabs() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="products" />
      <Tabs.Screen name="sales" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

import { Tabs } from 'expo-router/js-tabs';
import { Heart, House, ReceiptText, Search, User } from '@kiosk/ui/icons';
import { t } from '@/i18n';
import { tabBar } from '@kiosk/ui/tabs';
import { colors } from '@kiosk/ui';

const TabBar = tabBar('customer', () => ({
  home: { icon: House, label: t('tab.home') },
  explore: { icon: Search, label: t('tab.explore') },
  orders: { icon: ReceiptText, label: t('tab.orders') },
  favourites: { icon: Heart, label: t('tab.favourites') },
  account: { icon: User, label: t('tab.account') },
}));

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

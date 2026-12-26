import { colors } from '@kiosk/ui';
import { Heart, House, ReceiptText, Search, User } from '@kiosk/ui/icons';
import { TabBar } from '@kiosk/ui/tabs';
import { Tabs } from 'expo-router/js-tabs';
import { t } from '@/i18n';
import { useOrders } from '@/lib/data';

export default function CustomerTabs() {
  const active = useOrders('active').data?.orders.length ?? 0;
  return (
    <Tabs
      // Back goes to Home first, and out of the app from there.
      backBehavior="firstRoute"
      tabBar={(props) => (
        <TabBar
          {...props}
          role="customer"
          tabs={{
            home: { icon: House, label: t('tab.home') },
            explore: { icon: Search, label: t('tab.explore') },
            orders: {
              icon: ReceiptText,
              label: t('tab.orders'),
              count: active,
              counted: t('orders.activeCount', { n: active }),
            },
            favourites: { icon: Heart, label: t('tab.favourites') },
            account: { icon: User, label: t('tab.account') },
          }}
        />
      )}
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

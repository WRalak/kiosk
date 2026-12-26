import { colors } from '@kiosk/ui';
import { Bell, ChartColumn, LayoutDashboard, Menu, Package, ReceiptText } from '@kiosk/ui/icons';
import { Strip, TabBar } from '@kiosk/ui/tabs';
import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { t } from '@/i18n';
import { useShopOrders } from '@/lib/work';

/** Where the new orders are already on the page. */
const SHOWS_ORDERS = ['home', 'orders'];

export default function BusinessTabs() {
  const router = useRouter();
  const fresh = useShopOrders().data?.orders.filter((o) => o.status === 'pending').length ?? 0;
  const says = t(fresh === 1 ? 'nav.newOne' : 'nav.newMany', { n: fresh });
  return (
    <Tabs
      // Back goes to the dashboard first, and out of the app from there.
      backBehavior="firstRoute"
      tabBar={(props) => (
        <TabBar
          {...props}
          role="business"
          tabs={{
            home: { icon: LayoutDashboard, label: t('tab.dashboard') },
            orders: { icon: ReceiptText, label: t('tab.orders'), count: fresh, counted: says },
            products: { icon: Package, label: t('tab.products') },
            sales: { icon: ChartColumn, label: t('tab.sales') },
            account: { icon: Menu, label: t('tab.more') },
          }}
          above={(current) =>
            fresh > 0 &&
            !SHOWS_ORDERS.includes(current) && (
              <Strip
                icon={Bell}
                title={says}
                tint={colors.charcoal}
                ink={colors.white}
                onPress={() => router.navigate('/orders')}
              />
            )
          }
        />
      )}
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

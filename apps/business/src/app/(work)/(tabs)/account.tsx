import { useRouter } from 'expo-router';
import {
  Boxes,
  Building2,
  Calculator,
  ClipboardCheck,
  Clock,
  IdCard,
  Megaphone,
  Store,
  Tag,
  Users,
  Wallet,
} from '@kiosk/ui/icons';
import { AccountRest, AccountTop } from '@kiosk/authentication/account';
import { Menu, MenuRow, Screen } from '@kiosk/ui';
import { openingText } from '@kiosk/ui/hours';
import { TabHead } from '@kiosk/ui/tabs';
import type { ComponentProps } from 'react';
import { ShopState } from '@/components/shop-state';
import { t } from '@/i18n';
import { useCan, useShop } from '@/lib/work';

type Item = Pick<ComponentProps<typeof MenuRow>, 'icon' | 'label' | 'note' | 'onPress'>;
/** Only what this person may open. A group with nothing in it isn't shown. */
const Group = ({ title, items }: { title: string; items: (Item | false)[] }) => {
  const shown = items.filter((i) => i !== false);
  return shown.length ? (
    <Menu title={title}>
      {shown.map((item, i) => (
        <MenuRow key={item.label} {...item} last={i === shown.length - 1} />
      ))}
    </Menu>
  ) : null;
};

/** Everything that isn't needed all day, in groups by what it is about. */
export default function More() {
  const router = useRouter();
  const shop = useShop().data;
  const products = useCan('products');
  const promotions = useCan('promotions');
  const sales = useCan('sales');
  const profile = useCan('profile');
  const staff = useCan('staff');
  return (
    <Screen top={12}>
      <TabHead title={t('tab.more')}>
        <ShopState />
      </TabHead>
      <AccountTop />
      {shop && (
        <>
          <Group
            title={t('shop.youAre', { shop: shop.name, role: t(`staff.${shop.staffRole}`) })}
            items={[
              {
                icon: Clock,
                label: t('shop.hours'),
                note: openingText(shop.hours),
                onPress: () => router.push('/hours'),
              },
              {
                icon: Store,
                label: t('shop.profile'),
                note: `${shop.estate} · ${shop.till}`,
                onPress: () => router.push('/profile'),
              },
              {
                icon: Building2,
                label: t('branch.title'),
                note: t('branch.menuNote'),
                onPress: () => router.push('/branches'),
              },
              profile && {
                icon: IdCard,
                label: t('licence.title'),
                note: t('licence.menuNote'),
                onPress: () => router.push('/licences'),
              },
              shop.staffRole === 'owner' && {
                icon: ClipboardCheck,
                label: t('reg.details'),
                note: t('reg.detailsNote'),
                onPress: () => router.push('/details'),
              },
              staff && {
                icon: Users,
                label: t('staffPage.menu'),
                note: t('staffPage.menuNote'),
                onPress: () => router.push('/staff'),
              },
            ]}
          />
          <Group
            title={t('more.selling')}
            items={[
              products && {
                icon: Boxes,
                label: t('inventory.title'),
                note: t('more.stockNote'),
                onPress: () => router.push('/inventory'),
              },
              promotions && {
                icon: Tag,
                label: t('promos.title'),
                note: t('more.promosNote'),
                onPress: () => router.push('/promotions'),
              },
              promotions && {
                icon: Megaphone,
                label: t('grow.title'),
                note: t('grow.menuNote'),
                onPress: () => router.push('/grow'),
              },
            ]}
          />
          <Group
            title={t('more.money')}
            items={[
              sales && {
                icon: Wallet,
                label: t('more.settlements'),
                note: t('more.settlementsNote'),
                onPress: () => router.navigate({ pathname: '/sales', params: { tab: 'payouts' } }),
              },
              sales && {
                icon: Calculator,
                label: t('day.title'),
                note: t('day.menuNote'),
                onPress: () => router.push('/day'),
              },
            ]}
          />
        </>
      )}
      <AccountRest />
    </Screen>
  );
}

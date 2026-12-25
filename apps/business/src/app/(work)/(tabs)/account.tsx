import { useRouter } from 'expo-router';
import { Building2, Calculator, Clock, IdCard, Megaphone, Store, Users } from '@kiosk/ui/icons';
import { AccountRest, AccountTop } from '@kiosk/authentication/account';
import { Menu, MenuRow, Screen } from '@kiosk/ui';
import { openingText } from '@kiosk/ui/hours';
import { t } from '@/i18n';
import { useCan, useShop } from '@/lib/work';

export default function BusinessAccount() {
  const router = useRouter();
  const shop = useShop().data;
  const [staff, grow, sales, profile] = [
    useCan('staff'),
    useCan('promotions'),
    useCan('sales'),
    useCan('profile'),
  ];
  return (
    <Screen top={18}>
      <AccountTop />
      {shop && (
        <Menu title={t('shop.youAre', { shop: shop.name, role: t(`staff.${shop.staffRole}`) })}>
          <MenuRow
            icon={Store}
            label={t('shop.profile')}
            note={`${shop.estate} · ${shop.till}`}
            onPress={() => router.push('/profile')}
          />
          <MenuRow
            icon={Building2}
            label={t('branch.title')}
            note={t('branch.menuNote')}
            onPress={() => router.push('/branches')}
          />
          {profile && (
            <MenuRow
              icon={IdCard}
              label={t('licence.title')}
              note={t('licence.menuNote')}
              onPress={() => router.push('/licences')}
            />
          )}
          {sales && (
            <MenuRow
              icon={Calculator}
              label={t('day.title')}
              note={t('day.menuNote')}
              onPress={() => router.push('/day')}
            />
          )}
          <MenuRow
            last={!staff && !grow}
            icon={Clock}
            label={t('shop.hours')}
            note={openingText(shop.hours)}
            onPress={() => router.push('/hours')}
          />
          {staff && (
            <MenuRow
              last={!grow}
              icon={Users}
              label={t('staffPage.menu')}
              note={t('staffPage.menuNote')}
              onPress={() => router.push('/staff')}
            />
          )}
          {grow && (
            <MenuRow
              last
              icon={Megaphone}
              label={t('grow.title')}
              note={t('grow.menuNote')}
              onPress={() => router.push('/grow')}
            />
          )}
        </Menu>
      )}
      <AccountRest />
    </Screen>
  );
}

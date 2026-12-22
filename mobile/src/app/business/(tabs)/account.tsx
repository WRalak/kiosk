import { useRouter } from 'expo-router';
import { Clock, Megaphone, Store, Users } from 'lucide-react-native';
import { AccountRest, AccountTop } from '@/components/account';
import { Menu, MenuRow, Screen } from '@/components/ui';
import { t } from '@/i18n';
import { useCan, useShop } from '@/lib/work';

export default function BusinessAccount() {
  const router = useRouter();
  const shop = useShop().data;
  const [staff, grow] = [useCan('staff'), useCan('promotions')];
  return (
    <Screen top={18}>
      <AccountTop role="business" />
      {shop && (
        <Menu title={t('shop.youAre', { shop: shop.name, role: t(`staff.${shop.staffRole}`) })}>
          <MenuRow
            icon={Store}
            label={t('shop.profile')}
            note={`${shop.estate} · ${shop.till}`}
            onPress={() => router.push('/business/profile')}
          />
          <MenuRow
            last={!staff && !grow}
            icon={Clock}
            label={t('shop.hours')}
            note={`${shop.opensAt} – ${shop.closesAt}`}
            onPress={() => router.push('/business/profile')}
          />
          {staff && (
            <MenuRow
              last={!grow}
              icon={Users}
              label={t('staffPage.menu')}
              note={t('staffPage.menuNote')}
              onPress={() => router.push('/business/staff')}
            />
          )}
          {grow && (
            <MenuRow
              last
              icon={Megaphone}
              label={t('grow.title')}
              note={t('grow.menuNote')}
              onPress={() => router.push('/business/grow')}
            />
          )}
        </Menu>
      )}
      <AccountRest />
    </Screen>
  );
}

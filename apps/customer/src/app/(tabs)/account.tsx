import { formatMoney } from '@kiosk/utilities';
import { rewardsResponse } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Banknote, Gift, MapPin, ReceiptText, Users } from '@kiosk/ui/icons';
import { AccountRest, AccountTop } from '@kiosk/authentication/account';
import { BasketButton } from '@/components/basket-button';
import { useSignIn } from '@/components/guest';
import { Button, Card, colors, Menu, MenuRow, Screen, Text } from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useAddresses, useOrders } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';
import { useSession } from '@kiosk/authentication';

export default function Account() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const signIn = useSignIn();
  const addresses = useAddresses();
  const orders = useOrders('active');
  const rewards = useLoad(['rewards'], () => api('GET', '/v1/customer/rewards', rewardsResponse), {
    enabled: signedIn,
  });
  return (
    <Screen top={12}>
      <TabHead title={t('tab.account')}>
        <BasketButton />
      </TabHead>
      {signedIn && me ? (
        <>
          <AccountTop />
          <Menu title={t('account.shopping')}>
            <MenuRow
              icon={MapPin}
              label={t('account.addresses')}
              note={addresses.data && t('account.saved', { n: addresses.data.addresses.length })}
              onPress={() => router.push('/addresses')}
            />
            <MenuRow
              icon={Gift}
              label={t('people.title')}
              note={t('people.accountNote')}
              onPress={() => router.push('/people')}
            />
            <MenuRow
              icon={ReceiptText}
              label={t('account.orders')}
              note={orders.data && t('account.activeOrders', { n: orders.data.orders.length })}
              onPress={() => router.navigate('/orders')}
            />
            <MenuRow
              icon={Users}
              label={t('group.title')}
              note={t('group.intro')}
              onPress={() => router.push('/group')}
            />
            <MenuRow
              icon={Gift}
              label={t('rewards.title')}
              note={
                rewards.data &&
                t('rewards.menu', {
                  credit: formatMoney(rewards.data.credit),
                  points: rewards.data.points.balance,
                })
              }
              onPress={() => router.push('/rewards')}
            />
            <MenuRow
              last
              icon={Banknote}
              label={t('account.refunds')}
              note={t('account.refundsNote')}
              onPress={() => router.push('/refund')}
            />
          </Menu>
        </>
      ) : (
        <>
          <Card tint={colors.orangeTint}>
            <Text v="strong">{t('account.guest')}</Text>
            <Text v="small">{t('home.guest')}</Text>
            <Button label={t('common.signIn')} onPress={signIn} />
          </Card>
        </>
      )}
      <AccountRest />
    </Screen>
  );
}

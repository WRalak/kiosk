import { formatKsh } from '@kiosk/utilities';
import { rewardsResponse } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Banknote, Gift, MapPin, ReceiptText } from '@/components/icons';
import { AccountRest, AccountTop } from '@/components/account';
import { useSignIn } from '@/components/guest';
import { Button, Card, colors, Menu, MenuRow, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useAddresses, useOrders } from '@/lib/data';
import { useRoleQuery } from '@/lib/query';
import { useSession } from '@/stores/session';

export default function Account() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const signIn = useSignIn();
  const addresses = useAddresses();
  const orders = useOrders('active');
  const rewards = useRoleQuery(['rewards'], () => api('GET', '/v1/customer/rewards', rewardsResponse), {
    enabled: signedIn,
  });
  return (
    <Screen top={18}>
      {signedIn && me ? (
        <>
          <AccountTop role="customer" />
          <Menu title={t('account.shopping')}>
            <MenuRow
              icon={MapPin}
              label={t('account.addresses')}
              note={addresses.data && t('account.saved', { n: addresses.data.addresses.length })}
              onPress={() => router.push('/customer/addresses')}
            />
            <MenuRow
              icon={ReceiptText}
              label={t('account.orders')}
              note={orders.data && t('account.activeOrders', { n: orders.data.orders.length })}
              onPress={() => router.navigate('/customer/orders')}
            />
            <MenuRow
              icon={Gift}
              label={t('rewards.title')}
              note={
                rewards.data &&
                t('rewards.menu', {
                  credit: formatKsh(rewards.data.credit),
                  points: rewards.data.points.balance,
                })
              }
              onPress={() => router.push('/customer/rewards')}
            />
            <MenuRow
              last
              icon={Banknote}
              label={t('account.refunds')}
              note={t('account.refundsNote')}
              onPress={() => router.push('/customer/refund')}
            />
          </Menu>
        </>
      ) : (
        <>
          <Text v="h1">{t('tab.account')}</Text>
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

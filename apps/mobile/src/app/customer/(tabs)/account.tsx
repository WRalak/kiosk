import { formatPhone, okResponse } from '@kiosk/shared';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Banknote,
  FileText,
  LogOut,
  MapPin,
  MessageCircle,
  ReceiptText,
  Repeat,
  Shield,
  Trash2,
} from 'lucide-react-native';
import { Linking, Pressable, View } from 'react-native';
import { useSignIn } from '@/components/guest';
import { Button, Card, colors, font, Menu, MenuRow, Picture, Row, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { avatars, roleArt } from '@/lib/art';
import { PRIVACY_URL, SUPPORT_PHONE } from '@/lib/config';
import { useAddresses, useOrders } from '@/lib/data';
import { leave } from '@/lib/query';
import { useSession } from '@/stores/session';

export default function Account() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const signIn = useSignIn();
  const addresses = useAddresses();
  const orders = useOrders('active');
  const logout = useMutation({
    // Leave this phone even if the server can't be reached; the token goes either way.
    mutationFn: () => api('POST', '/v1/auth/logout', okResponse).catch(() => {}),
    onSettled: async () => {
      await leave();
      router.replace('/');
    },
  });
  return (
    <Screen top={18}>
      {signedIn && me ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t('account.edit')}
            onPress={() => router.push('/auth/profile?edit=1')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <Picture source={avatars.customer} size={60} round={30} />
            <View style={{ flex: 1 }}>
              <Text v="h2">{me.name}</Text>
              <Text>{[formatPhone(me.phone), me.email].filter(Boolean).join(' · ')}</Text>
            </View>
          </Pressable>
          <Card tint={colors.orange}>
            <Row gap={12}>
              <Picture source={roleArt.customer} size={44} />
              <View style={{ flex: 1 }}>
                <Text v="tiny" color={colors.charcoal}>
                  {t('account.role')}
                </Text>
                <Text v="title" style={{ fontSize: 17, textTransform: 'uppercase' }}>
                  {t('role.customer')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                hitSlop={4}
                onPress={() => router.push('/roles')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 38,
                  paddingHorizontal: 12,
                  borderRadius: 19,
                  backgroundColor: 'rgba(255,255,255,0.92)',
                }}
              >
                <Repeat size={16} color={colors.charcoal} />
                <Text v="label" style={{ fontFamily: font.bold }}>
                  {t('account.switch')}
                </Text>
              </Pressable>
            </Row>
          </Card>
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
      <Menu title={t('account.app')}>
        <MenuRow
          last
          icon={MessageCircle}
          label={t('account.support')}
          note={t('account.supportNote', { phone: SUPPORT_PHONE })}
          onPress={() => void Linking.openURL(`tel:${SUPPORT_PHONE.replace(/ /g, '')}`)}
        />
      </Menu>
      <Menu title={t('account.privacy')}>
        <MenuRow
          icon={Shield}
          label={t('account.permissions')}
          note={t('account.permissionsNote')}
          onPress={() => router.push('/privacy')}
        />
        <MenuRow
          last={!signedIn}
          icon={FileText}
          label={t('account.policy')}
          note={PRIVACY_URL.replace('https://', '')}
          onPress={() => void Linking.openURL(PRIVACY_URL)}
        />
        {signedIn && (
          <MenuRow
            last
            danger
            icon={Trash2}
            label={t('account.delete')}
            note={t('account.deleteNote')}
            onPress={() => router.push('/delete')}
          />
        )}
      </Menu>
      {signedIn && (
        <Button
          kind="outline"
          icon={LogOut}
          label={t('account.logout')}
          busy={logout.isPending}
          onPress={() => logout.mutate()}
        />
      )}
    </Screen>
  );
}

import type { Role } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { meResponse, okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Bell,
  FileText,
  Globe,
  LogOut,
  MessageCircle,
  Motorbike,
  Phone,
  Repeat,
  Shield,
  Trash2,
} from '@/components/icons';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { avatars, roleArt } from '@/lib/art';
import { PRIVACY_URL, SUPPORT_PHONE } from '@/lib/config';
import { askForPush, pushSupported } from '@/lib/push';
import { leave } from '@/lib/query';
import { useBasket } from '@/stores/basket';
import { useSession } from '@/stores/session';
import { message } from './states';
import { Button, Card, colors, ErrorText, font, Menu, MenuRow, Picture, Row, Sheet, Text } from './ui';

const LOOK = {
  customer: [colors.orange, colors.charcoal],
  business: [colors.yellow, colors.charcoal],
  rider: [colors.green, colors.white],
} as const;

/** Who is signed in, and which role they are using. */
export function AccountTop({ role }: { role: Role }) {
  const router = useRouter();
  const me = useSession((s) => s.me);
  const [tint, ink] = LOOK[role];
  if (!me) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t('account.edit')}
        onPress={() => router.push('/auth/profile?edit=1')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Picture source={role === 'rider' ? avatars.rider : avatars.customer} size={60} round={30} />
        <View style={{ flex: 1 }}>
          <Text v="h2">{me.name}</Text>
          <Text>{[formatPhone(me.phone), me.email].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      <Card tint={tint}>
        <Row gap={12}>
          {role === 'rider' ? (
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: colors.greenDark,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Motorbike size={24} color={colors.white} />
            </View>
          ) : (
            <Picture source={roleArt[role]} size={44} />
          )}
          <View style={{ flex: 1 }}>
            <Text v="tiny" color={ink}>
              {t('account.role')}
            </Text>
            <Text v="title" color={ink} style={{ fontSize: 17, textTransform: 'uppercase' }}>
              {t(`role.${role}`)}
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
    </>
  );
}

/** App, privacy and log-out rows, the same for every role. */
export function AccountRest() {
  const router = useRouter();
  const { signedIn, me, setMe } = useSession();
  const [open, setOpen] = useState<'push' | 'language' | 'support' | null>(null);
  const push = useMutation({
    mutationFn: async (on: boolean) => {
      const token = on ? await askForPush() : null;
      if (on && !token) throw new Error(t('push.denied'));
      return api('PUT', '/v1/me/push', meResponse, { token });
    },
    onSuccess: (next) => {
      setMe(next);
      setOpen(null);
    },
  });
  const logout = useMutation({
    // Leave this phone even if the server can't be reached; the token goes either way.
    mutationFn: () => api('POST', '/v1/auth/logout', okResponse).catch(() => {}),
    onSettled: async () => {
      useBasket.getState().clear();
      await leave();
      router.replace('/');
    },
  });
  const close = () => setOpen(null);
  const call = () => void Linking.openURL(`tel:${SUPPORT_PHONE.replace(/ /g, '')}`);
  return (
    <>
      <Menu title={t('account.app')}>
        {signedIn && (
          <MenuRow
            icon={Bell}
            label={t('account.notifications')}
            note={t(me?.push ? 'account.notificationsOn' : 'account.notificationsOff')}
            onPress={() => {
              push.reset();
              setOpen('push');
            }}
          />
        )}
        <MenuRow
          icon={Globe}
          label={t('account.language')}
          note={t('account.languageNow')}
          onPress={() => setOpen('language')}
        />
        <MenuRow
          last
          icon={MessageCircle}
          label={t('account.support')}
          note={t('account.supportNote', { phone: SUPPORT_PHONE })}
          onPress={() => (signedIn ? setOpen('support') : call())}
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
          note={PRIVACY_URL.replace(/^https?:\/\//, '')}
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
      <Sheet open={open === 'push'} onClose={close} title={t(me?.push ? 'push.offTitle' : 'push.title')}>
        <Text>{t(me?.push ? 'push.offBody' : 'push.body')}</Text>
        {push.error && <ErrorText>{message(push.error)}</ErrorText>}
        {pushSupported || me?.push ? (
          <Button
            label={t(me?.push ? 'push.turnOff' : 'push.turnOn')}
            busy={push.isPending}
            onPress={() => push.mutate(!me?.push)}
          />
        ) : (
          <Text v="small">{t('push.unsupported')}</Text>
        )}
        <Button kind="outline" label={t('common.notNow')} onPress={close} />
      </Sheet>
      <Sheet open={open === 'language'} onClose={close} title={t('account.language')}>
        <Text>{t('account.languageBody')}</Text>
        <Button kind="outline" label={t('common.close')} onPress={close} />
      </Sheet>
      <Sheet open={open === 'support'} onClose={close} title={t('account.support')}>
        <Button
          icon={MessageCircle}
          label={t('support.write')}
          onPress={() => {
            close();
            router.push('/support');
          }}
        />
        <Button
          kind="outline"
          icon={Phone}
          label={t('support.call', { phone: SUPPORT_PHONE })}
          onPress={call}
        />
      </Sheet>
    </>
  );
}

import Constants from 'expo-constants';
import { formatPhone } from '@kiosk/utilities';
import { meResponse, okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  FileText,
  Globe,
  LogOut,
  MessageCircle,
  Phone,
  Shield,
  Signal,
  Tag,
  Trash2,
} from '@kiosk/ui/icons';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { t } from '@kiosk/ui/i18n';
import { api } from '@kiosk/api-client';
import { avatars } from '@kiosk/ui/brand';
import { APP, PRIVACY_URL, SUPPORT_PHONE } from '@kiosk/api-client/config';
import { askForPush, pushSupported } from './push';
import { leave, useSession } from '.';
import { useNotices } from './notices';
import { message } from '@kiosk/ui/states';
import { useMarket } from '@kiosk/api-client/market';
import { useSettings } from '@kiosk/api-client/settings';
import { LANGUAGES } from '@kiosk/shared-types';
import { Button, Choice, ErrorText, Toggle, Menu, MenuRow, Picture, Sheet, Text } from '@kiosk/ui';

/** Who is signed in. Tap to change the name or email. */
export function AccountTop() {
  const router = useRouter();
  const me = useSession((s) => s.me);
  if (!me) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t('account.edit')}
      onPress={() => router.push('/auth/profile?edit=1')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <Picture source={APP === 'rider' ? avatars.rider : avatars.customer} size={60} round={30} />
      <View style={{ flex: 1 }}>
        <Text v="h2">{me.name}</Text>
        <Text>{[formatPhone(me.phone), me.email].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );
}

/** App, privacy and log-out rows. Also shown while an application is waiting, so nobody is locked in. */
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
  const offers = useMutation({
    mutationFn: (marketing: boolean) => api('POST', '/v1/me/consents', meResponse, { marketing }),
    onSuccess: setMe,
  });
  const logout = useMutation({
    // Leave this phone even if the server can't be reached; the token goes either way.
    mutationFn: () => api('POST', '/v1/auth/logout', okResponse).catch(() => {}),
    onSettled: async () => {
      await leave();
      router.replace('/');
    },
  });
  const notices = useNotices(signedIn && APP !== 'customer');
  const settings = useSettings();
  const market = useMarket();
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
        {signedIn && APP !== 'customer' && (
          <MenuRow
            icon={MessageCircle}
            label={t('notices.title')}
            note={notices.data?.unread ? t('notices.unread', { n: notices.data.unread }) : t('notices.note')}
            onPress={() => router.push('/notices')}
          />
        )}
        {signedIn && APP === 'customer' && (
          <MenuRow
            icon={Tag}
            label={t('account.offers')}
            note={t('account.offersNote')}
            end={
              <Toggle
                on={offers.isPending ? offers.variables : Boolean(me?.marketing)}
                label={t('account.offers')}
                onChange={(on) => offers.mutate(on)}
              />
            }
          />
        )}
        <MenuRow
          icon={Globe}
          label={t('account.language')}
          note={LANGUAGES[settings.language].name}
          onPress={() => setOpen('language')}
        />
        <MenuRow
          icon={Signal}
          label={t('saver.title')}
          note={t('saver.note')}
          end={
            <Toggle
              on={settings.saver}
              label={t('saver.title')}
              onChange={(saver) => settings.set({ saver })}
            />
          }
        />
        <MenuRow
          icon={BookOpen}
          label={t('tour.again')}
          note={t('tour.againNote')}
          onPress={() => router.push('/onboarding?again=1')}
        />
        {signedIn && (
          <MenuRow
            icon={ClipboardCheck}
            label={t('problem.title')}
            note={t('problem.menu')}
            onPress={() => router.push('/problems')}
          />
        )}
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
      <Text v="tiny" center>
        {[Constants.expoConfig?.name, Constants.expoConfig?.version, Constants.expoConfig?.extra?.copy]
          .filter(Boolean)
          .join(' · ')}
      </Text>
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
        {market.languages.map((key) => (
          <Choice
            key={key}
            label={LANGUAGES[key].name}
            on={settings.language === key}
            onPress={() => {
              close();
              settings.set({ language: key });
              if (signedIn) void api('PATCH', '/v1/me', meResponse, { language: key }).then(setMe, () => {});
            }}
          />
        ))}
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

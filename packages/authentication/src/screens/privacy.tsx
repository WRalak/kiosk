import { logoutOthersResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { message } from '@kiosk/ui/states';
import { Button, Card, colors, Confirm, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { api } from '@kiosk/api-client';
import { APP, PHOTO_CREDITS_URL, PRIVACY_URL } from '@kiosk/api-client/config';
import { useSession } from '..';

/** Someone who lost a phone, or lent one, can end every other sign-in from here. */
function OtherPhones() {
  const [asking, setAsking] = useState(false);
  const out = useMutation({
    mutationFn: () => api('POST', '/v1/auth/logout-others', logoutOthersResponse),
    onSuccess: () => setAsking(false),
  });
  return (
    <Card>
      <Text v="strong">{t('privacy.phones')}</Text>
      <Text v="small" color={colors.charcoal} accessibilityLiveRegion="polite">
        {out.data
          ? t(out.data.signedOut === 1 ? 'privacy.phonesOne' : 'privacy.phonesDone', {
              n: out.data.signedOut,
            })
          : t('privacy.phonesBody')}
      </Text>
      <Button small kind="quiet" label={t('privacy.phonesOut')} onPress={() => setAsking(true)} />
      <Confirm
        open={asking}
        title={t('privacy.phonesOut')}
        body={out.error ? message(out.error) : t('privacy.phonesAsk')}
        yes={t('privacy.phonesOut')}
        busy={out.isPending}
        onYes={() => out.mutate()}
        onClose={() => setAsking(false)}
      />
    </Card>
  );
}

/** The customer app never asks for the camera. */
const TOPICS = (['location', 'camera', 'notifications', 'phone', 'payments'] as const).filter(
  (topic) => topic !== 'camera' || APP !== 'customer',
);

export default function Privacy() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  return (
    <Screen title={t('privacy.title')}>
      <Text v="h2">{t('privacy.heading')}</Text>
      {TOPICS.map((topic) => (
        <Card key={topic} gap={4}>
          <Text v="strong">{t(`privacy.${topic}`)}</Text>
          <Text v="small" color={colors.charcoal}>
            {t(`privacy.${topic}Body`)}
          </Text>
        </Card>
      ))}
      {signedIn && <OtherPhones />}
      <Button kind="outline" label={t('privacy.settings')} onPress={() => void Linking.openSettings()} />
      <Button kind="outline" label={t('privacy.full')} onPress={() => void Linking.openURL(PRIVACY_URL)} />
      <Button
        kind="quiet"
        label={t('privacy.photos')}
        onPress={() => void Linking.openURL(PHOTO_CREDITS_URL)}
      />
      {signedIn && <Button kind="quiet" label={t('account.delete')} onPress={() => router.push('/delete')} />}
    </Screen>
  );
}

import { logoutOthersResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { message } from '@/components/states';
import { Button, Card, colors, Confirm, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { PRIVACY_URL } from '@/lib/config';
import { useSession } from '@/stores/session';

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

export default function Privacy() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  return (
    <Screen title={t('privacy.title')}>
      <Text v="h2">{t('privacy.heading')}</Text>
      {(['location', 'camera', 'notifications', 'phone', 'payments'] as const).map((topic) => (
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
      {signedIn && <Button kind="quiet" label={t('account.delete')} onPress={() => router.push('/delete')} />}
    </Screen>
  );
}

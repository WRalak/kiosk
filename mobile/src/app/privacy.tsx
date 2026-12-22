import { Linking } from 'react-native';
import { Button, Card, colors, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { PRIVACY_URL } from '@/lib/config';

export default function Privacy() {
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
      <Button kind="outline" label={t('privacy.full')} onPress={() => void Linking.openURL(PRIVACY_URL)} />
    </Screen>
  );
}

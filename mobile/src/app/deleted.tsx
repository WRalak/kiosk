import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { View } from 'react-native';
import { Button, colors, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';

export default function Deleted() {
  const router = useRouter();
  return (
    <Screen footer={<Button label={t('common.close')} onPress={() => router.replace('/')} />}>
      <View style={{ alignItems: 'center', gap: 14, paddingTop: 120, paddingHorizontal: 8 }}>
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 48,
            backgroundColor: colors.sand,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Check size={44} color={colors.charcoal} />
        </View>
        <Text v="h1" center style={{ fontSize: 24, lineHeight: 28 }}>
          {t('deleted.title')}
        </Text>
        <Text center>{t('deleted.body')}</Text>
      </View>
    </Screen>
  );
}

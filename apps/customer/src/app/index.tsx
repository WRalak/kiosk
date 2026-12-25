import { useSession } from '@kiosk/authentication';
import { Button, colors, Picture, Screen, Text } from '@kiosk/ui';
import { CATEGORY_ART } from '@kiosk/ui/art';
import { Logo } from '@kiosk/ui/logo';
import { Redirect, useRouter } from 'expo-router';
import { View } from 'react-native';
import { t } from '@/i18n';
import { useGuest } from '@/stores/guest';

export default function Welcome() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const browsing = useGuest((s) => s.browsing);
  if (signedIn || browsing) return <Redirect href="/home" />;
  return (
    <Screen
      top={40}
      footer={
        <>
          <Button
            kind="orange"
            label={t('welcome.browse')}
            onPress={() => {
              useGuest.setState({ browsing: true });
              router.replace('/home');
            }}
          />
          <Button
            kind="outline"
            label={t('welcome.login')}
            onPress={() => {
              useGuest.setState({ returnTo: null });
              router.push('/auth/phone');
            }}
          />
          <Text v="tiny" center>
            {t('welcome.terms')}
          </Text>
        </>
      }
    >
      <View style={{ alignItems: 'center', gap: 14 }}>
        <Logo size={68} />
        <Text v="h1" center style={{ marginTop: 6 }}>
          {t('app.tagline')}
        </Text>
        <Text center>{t('welcome.intro')}</Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 12,
            paddingTop: 10,
          }}
        >
          {(['restaurants', 'groceries', 'mama_mboga', 'gas'] as const).map((key) => (
            <Picture
              key={key}
              source={CATEGORY_ART[key]!}
              size={118}
              round={28}
              contain
              style={{ backgroundColor: colors.orangeTint }}
            />
          ))}
        </View>
      </View>
    </Screen>
  );
}

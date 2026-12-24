import { useSession } from '@kiosk/authentication';
import { Button, colors, Hero, Picture, Screen, Text } from '@kiosk/ui';
import { CATEGORY_ART } from '@kiosk/ui/art';
import { logo } from '@kiosk/ui/brand';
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
      top={0}
      dark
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
      <Hero>
        <Picture
          source={logo}
          size={64}
          round={18}
          accessible
          accessibilityLabel="KIOSK"
          style={{ backgroundColor: 'transparent' }}
        />
        <Text v="display" color={colors.white} style={{ marginTop: 6 }}>
          {t('app.tagline')}
        </Text>
        <Text color={colors.line}>{t('welcome.intro')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 16 }}>
          {(['restaurants', 'groceries', 'mama_mboga', 'gas'] as const).map((key) => (
            <Picture key={key} source={CATEGORY_ART[key]!} size={118} round={28} contain />
          ))}
        </View>
      </Hero>
    </Screen>
  );
}

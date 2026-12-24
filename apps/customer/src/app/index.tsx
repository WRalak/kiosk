import { useSession } from '@kiosk/authentication';
import { Button, Picture, Screen, Text } from '@kiosk/ui';
import { logo, roleArt } from '@kiosk/ui/brand';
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
      top={48}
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
      <Picture
        source={logo}
        size={64}
        round={18}
        accessible
        accessibilityLabel="KIOSK"
        style={{ backgroundColor: 'transparent' }}
      />
      <Text v="display" style={{ marginTop: 6 }}>
        {t('app.tagline')}
      </Text>
      <Text>{t('welcome.intro')}</Text>
      <View style={{ alignItems: 'center', paddingVertical: 24 }}>
        <Picture source={roleArt.customer} size={200} round={48} />
      </View>
    </Screen>
  );
}

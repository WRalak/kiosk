import { useSession } from '@kiosk/authentication';
import { useTourSeen } from '@kiosk/authentication/tour';
import { Button, Screen, Text } from '@kiosk/ui';
import { Logo } from '@kiosk/ui/logo';
import { Image } from 'expo-image';
import { Redirect, useRouter } from 'expo-router';
import { View } from 'react-native';
import { t } from '@/i18n';
import { PICTURES } from '@/pictures';
import { useGuest } from '@/stores/guest';

export default function Welcome() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const browsing = useGuest((s) => s.browsing);
  const seen = useTourSeen((s) => s.seen);
  if (signedIn || browsing) return <Redirect href="/home" />;
  if (!seen) return <Redirect href="/onboarding" />;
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
        <Logo size={60} />
        <Text v="h1" center style={{ marginTop: 6 }}>
          {t('app.tagline')}
        </Text>
        <Text center>{t('welcome.intro')}</Text>
        <Image
          source={PICTURES[5]}
          contentFit="cover"
          contentPosition="bottom"
          accessible={false}
          style={{ width: '100%', aspectRatio: 1.25, borderRadius: 28, marginTop: 8 }}
        />
      </View>
    </Screen>
  );
}

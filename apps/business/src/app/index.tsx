import { useSession } from '@kiosk/authentication';
import { useTourSeen } from '@kiosk/authentication/tour';
import { workPage } from '@kiosk/authentication/work';
import { Button, Card, colors, Row, Screen, Text } from '@kiosk/ui';
import { Logo } from '@kiosk/ui/logo';
import { ReceiptText, Store, Wallet } from '@kiosk/ui/icons';
import { Redirect, useRouter } from 'expo-router';
import { View } from 'react-native';
import { t } from '@/i18n';

const POINTS = [
  { icon: Store, title: 'welcome.point1', body: 'welcome.point1Body' },
  { icon: ReceiptText, title: 'welcome.point2', body: 'welcome.point2Body' },
  { icon: Wallet, title: 'welcome.point3', body: 'welcome.point3Body' },
] as const;

export default function Welcome() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const seen = useTourSeen((s) => s.seen);
  if (signedIn) return <Redirect href={workPage(me)} />;
  if (!seen) return <Redirect href="/onboarding" />;
  return (
    <Screen
      top={48}
      footer={
        <>
          <Button kind="yellow" label={t('welcome.start')} onPress={() => router.push('/auth/phone')} />
          <Text v="tiny" center>
            {t('welcome.terms')}
          </Text>
        </>
      }
    >
      <Logo size={52} />
      <Text v="display">{t('welcome.title')}</Text>
      <Text>{t('welcome.intro')}</Text>
      {POINTS.map(({ icon: Icon, title, body }) => (
        <Card key={title}>
          <Row gap={14}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: colors.yellow,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon size={22} color={colors.charcoal} />
            </View>
            <View style={{ flex: 1 }}>
              <Text v="strong">{t(title)}</Text>
              <Text v="small">{t(body)}</Text>
            </View>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}

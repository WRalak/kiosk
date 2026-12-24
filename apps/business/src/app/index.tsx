import { useSession } from '@kiosk/authentication';
import { workPage } from '@kiosk/authentication/work';
import { Button, Card, colors, Picture, Row, Screen, Text } from '@kiosk/ui';
import { logo } from '@kiosk/ui/brand';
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
  if (signedIn) return <Redirect href={workPage(me)} />;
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
      <Row gap={12}>
        <Picture
          source={logo}
          size={56}
          round={16}
          accessible={false}
          style={{ backgroundColor: 'transparent' }}
        />
        <Text v="title">{t('welcome.app')}</Text>
      </Row>
      <Text v="display" style={{ marginTop: 6 }}>
        {t('welcome.title')}
      </Text>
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

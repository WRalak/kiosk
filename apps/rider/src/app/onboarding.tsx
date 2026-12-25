import { useTourEnd } from '@kiosk/authentication/tour';
import { Button, colors, IconButton, Row, Text } from '@kiosk/ui';
import { ArrowRight } from '@kiosk/ui/icons';
import { Logo } from '@kiosk/ui/logo';
import { TourMarks, TourPages, TourPicture, TourSkip, useTour } from '@kiosk/ui/tour';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { PICTURES } from '@/pictures';

/** The evening of the pictures, so they have no edge. */
const DUSK = '#0F5A30';
const KEYS = ['1', '2', '3', '4', '5', '6'] as const;

/** An evening on the road: dark, so it reads in the sun, with one large button a thumb can find. */
export default function Onboarding() {
  const tour = useTour(KEYS.length);
  const { again, end } = useTourEnd();
  const insets = useSafeAreaInsets();
  const pages = KEYS.map((n, i) => ({
    picture: PICTURES[i]!,
    title: t(`tour.${n}`),
    body: t(`tour.${n}Body`),
  }));
  return (
    <View style={{ flex: 1, backgroundColor: DUSK, paddingTop: insets.top }}>
      <StatusBar style="light" />
      <Row
        style={{ justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8, minHeight: 60 }}
      >
        <Logo size={38} color={colors.warm} bag={colors.warm} symbol={DUSK} />
        {(!tour.last || again) && (
          <TourSkip
            label={t(again ? 'common.close' : 'tour.skip')}
            onPress={() => end()}
            color={colors.warm}
            back="#FFFFFF1F"
          />
        )}
      </Row>
      <TourPages tour={tour} pages={pages}>
        {(page) => (
          <View style={{ flexGrow: 1, justifyContent: 'flex-end', gap: 22 }}>
            <TourPicture
              source={page.picture}
              height={Math.min(tour.width, tour.height * 0.48)}
              from="center"
            />
            <View style={{ paddingHorizontal: 24, gap: 10, paddingBottom: 12, minHeight: 172 }}>
              <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: colors.yellow }} />
              <Text v="h1" color={colors.warm} style={{ fontSize: 28, lineHeight: 33 }}>
                {page.title}
              </Text>
              <Text color="#DDF3E6" style={{ fontSize: 17, lineHeight: 25 }}>
                {page.body}
              </Text>
            </View>
          </View>
        )}
      </TourPages>
      <Row
        style={{
          justifyContent: 'space-between',
          minHeight: 64,
          paddingHorizontal: 24,
          marginTop: 8,
          marginBottom: Math.max(20, insets.bottom + 8),
        }}
      >
        {tour.last ? (
          <Button
            kind="yellow"
            label={t(again ? 'tour.done' : 'tour.go')}
            onPress={() => end('/auth/phone')}
            style={{ flex: 1, minHeight: 60 }}
          />
        ) : (
          <>
            <TourMarks tour={tour} on={colors.yellow} off="#FFFFFF40" shape="road" />
            <IconButton
              icon={ArrowRight}
              label={t('tour.next')}
              onPress={tour.next}
              size={28}
              style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.yellow }}
            />
          </>
        )}
      </Row>
    </View>
  );
}

import { useTourEnd } from '@kiosk/authentication/tour';
import { Button, colors, Row, Text } from '@kiosk/ui';
import { ArrowRight } from '@kiosk/ui/icons';
import { Logo } from '@kiosk/ui/logo';
import { TourMarks, TourPages, TourPicture, TourSkip, useTour } from '@kiosk/ui/tour';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { PICTURES } from '@/pictures';

/** The sky of the pictures, so they have no edge. */
const SKY = '#FFE7C2';
const KEYS = ['1', '2', '3', '4', '5', '6'] as const;

/** A walk through the neighbourhood: the picture fills the top, and the words come up on a sheet. */
export default function Onboarding() {
  const tour = useTour(KEYS.length);
  const { again, end } = useTourEnd();
  const insets = useSafeAreaInsets();
  const pages = KEYS.map((n, i) => ({
    picture: PICTURES[i]!,
    title: t(`tour.${n}`),
    body: t(`tour.${n}Body`),
  }));
  const picture = Math.min(tour.width * 1.14, tour.height * 0.58);
  return (
    <View style={{ flex: 1, backgroundColor: colors.warm }}>
      <TourPages tour={tour} pages={pages}>
        {(page, i) => (
          <View style={{ flexGrow: 1 }}>
            {/* On a tall phone there is more sky. */}
            <View
              style={{
                flexGrow: 1,
                justifyContent: 'flex-end',
                backgroundColor: SKY,
                paddingTop: insets.top,
              }}
            >
              <TourPicture source={page.picture} height={picture} />
            </View>
            <View
              style={{
                minHeight: 206,
                marginTop: -28,
                borderTopLeftRadius: 32,
                borderTopRightRadius: 32,
                backgroundColor: colors.warm,
                paddingHorizontal: 24,
                paddingTop: 26,
                paddingBottom: 12,
                gap: 10,
              }}
            >
              {i === KEYS.length - 1 && <Logo size={40} />}
              <Text v="h1">{page.title}</Text>
              <Text style={{ fontSize: 17, lineHeight: 25 }}>{page.body}</Text>
            </View>
          </View>
        )}
      </TourPages>
      <View style={{ position: 'absolute', top: insets.top + 8, right: 14 }}>
        {(!tour.last || again) && (
          <TourSkip
            label={t(again ? 'common.close' : 'tour.skip')}
            onPress={() => end()}
            color={colors.charcoal}
            back="#FFFFFFD9"
          />
        )}
      </View>
      <View style={{ paddingHorizontal: 24, paddingBottom: Math.max(20, insets.bottom + 8), paddingTop: 8 }}>
        {tour.last ? (
          <Button
            kind="orange"
            label={t(again ? 'tour.done' : 'tour.go')}
            onPress={() => end()}
            style={{ minHeight: 56 }}
          />
        ) : (
          <Row style={{ justifyContent: 'space-between' }}>
            <TourMarks tour={tour} on={colors.orange} off="#E7DCC6" />
            <Button
              kind="orange"
              icon={ArrowRight}
              label={t('tour.next')}
              onPress={tour.next}
              style={{ minHeight: 56, minWidth: 132, flexDirection: 'row-reverse' }}
            />
          </Row>
        )}
      </View>
    </View>
  );
}

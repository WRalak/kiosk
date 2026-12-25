import { useTourEnd } from '@kiosk/authentication/tour';
import { Button, colors, Row, Text } from '@kiosk/ui';
import { Mark } from '@kiosk/ui/logo';
import { TourMarks, TourPages, TourPicture, TourSkip, useTour } from '@kiosk/ui/tour';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { PICTURES } from '@/pictures';

const KEYS = ['1', '2', '3', '4', '5', '6'] as const;

/** Like a shop's own poster: the promise first, in large letters, and the shop floor under it. */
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
    <View style={{ flex: 1, backgroundColor: colors.yellow, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 10 }}>
        <TourMarks tour={tour} on={colors.charcoal} off="#20212433" shape="bars" />
        <Row style={{ justifyContent: 'space-between', minHeight: 48 }}>
          <Mark size={40} />
          {(!tour.last || again) && (
            <TourSkip
              label={t(again ? 'common.close' : 'tour.skip')}
              onPress={() => end()}
              color={colors.charcoal}
            />
          )}
        </Row>
      </View>
      <TourPages tour={tour} pages={pages}>
        {(page) => (
          <View style={{ flexGrow: 1, justifyContent: 'space-between', gap: 14 }}>
            <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 10 }}>
              <Text v="display" style={{ fontSize: 32, lineHeight: 37 }}>
                {page.title}
              </Text>
              <Text color={colors.charcoal} style={{ fontSize: 17, lineHeight: 25 }}>
                {page.body}
              </Text>
            </View>
            <TourPicture source={page.picture} height={Math.min(tour.width, tour.height * 0.5)} />
          </View>
        )}
      </TourPages>
      <View
        style={{
          backgroundColor: colors.charcoal,
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: Math.max(20, insets.bottom + 8),
        }}
      >
        <Button
          kind="yellow"
          label={t(!tour.last ? 'tour.next' : again ? 'tour.done' : 'tour.go')}
          onPress={tour.last ? () => end('/auth/phone') : tour.next}
          style={{ minHeight: 56 }}
        />
      </View>
    </View>
  );
}

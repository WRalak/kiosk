import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
  type ScrollViewInstance,
} from 'react-native';
import { Text } from '.';
import { t } from './i18n';

export interface TourPage {
  picture: ImageSourcePropType;
  title: string;
  body: string;
}

/** Where someone is in the pages that show an app for the first time, and how they move. Each app draws its own pages. */
export function useTour(count: number) {
  const { width, height } = useWindowDimensions();
  const [at, setAt] = useState(0);
  const [still, setStill] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => {});
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => watch.remove();
  }, []);
  const go = (page: number) => {
    setAt(page);
    scroll.current?.scrollTo({ x: page * width, animated: !still });
  };
  useEffect(() => {
    // Android's back button goes a page back before it leaves.
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (at === 0) return false;
      go(at - 1);
      return true;
    });
    return () => back.remove();
  });
  // A turned or resized screen keeps its page.
  const page = useRef(0);
  useEffect(() => {
    page.current = at;
  }, [at]);
  useEffect(() => {
    scroll.current?.scrollTo({ x: page.current * width, animated: false });
  }, [width]);
  return { at, last: at === count - 1, count, width, height, scroll, go, setAt, next: () => go(at + 1) };
}
type Tour = ReturnType<typeof useTour>;

/** The pages side by side. Each scrolls down on its own, so large letters on a small phone still fit. */
export function TourPages({
  tour: { at, width, scroll, setAt },
  pages,
  children,
}: {
  tour: Tour;
  pages: TourPage[];
  children: (page: TourPage, i: number) => ReactNode;
}) {
  return (
    <ScrollView
      ref={scroll}
      horizontal
      pagingEnabled
      bounces={false}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      scrollEventThrottle={32}
      onScroll={(e) => {
        const near = e.nativeEvent.contentOffset.x / width;
        // Only once a page has settled, so the dots don't run ahead of a finger.
        if (Math.abs(near - Math.round(near)) < 0.02) setAt(Math.round(near));
      }}
      style={{ flex: 1 }}
    >
      {pages.map((page, i) => (
        <View
          key={page.title}
          // A browser puts each page in a box of its own, where only this makes it as tall as the screen.
          style={{ width, maxWidth: width, flexGrow: 1 }}
          // Someone using a screen reader hears only the page that is showing.
          accessibilityElementsHidden={i !== at}
          importantForAccessibility={i === at ? 'auto' : 'no-hide-descendants'}
          aria-hidden={i !== at}
        >
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1 }}
          >
            {children(page, i)}
          </ScrollView>
        </View>
      ))}
    </ScrollView>
  );
}

/** Pictures come with the app, so this works with no connection. They only decorate: the words say it all. */
export const TourPicture = ({
  source,
  height,
  from = 'bottom',
}: {
  source: TourPage['picture'];
  height: number;
  from?: 'bottom' | 'center';
}) => (
  <Image
    source={source as number}
    contentFit="cover"
    contentPosition={from}
    accessible={false}
    aria-hidden
    style={{ width: '100%', height }}
  />
);

export function TourMarks({
  tour: { at, count },
  on,
  off,
  shape = 'dots',
}: {
  tour: Tour;
  on: string;
  off: string;
  shape?: 'dots' | 'bars' | 'road';
}) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('tour.page', { n: at + 1, of: count })}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: shape === 'bars' ? 5 : 7 }}
    >
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={
            shape === 'bars'
              ? { flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= at ? on : off }
              : shape === 'road'
                ? { width: 18, height: 6, borderRadius: 2, backgroundColor: i <= at ? on : off }
                : {
                    width: i === at ? 26 : 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: i === at ? on : off,
                  }
          }
        />
      ))}
    </View>
  );
}

export const TourSkip = ({
  label,
  onPress,
  color,
  back,
}: {
  label: string;
  onPress: () => void;
  color: string;
  back?: string;
}) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    style={({ pressed }) => ({
      minHeight: 44,
      minWidth: 64,
      paddingHorizontal: 16,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: back,
      opacity: pressed ? 0.6 : 1,
    })}
  >
    <Text v="strong" color={color} maxFontSizeMultiplier={1.3}>
      {label}
    </Text>
  </Pressable>
);

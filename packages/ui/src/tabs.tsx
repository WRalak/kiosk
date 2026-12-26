import type { Role } from '@kiosk/shared-types';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Keyboard,
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chosen, colors, font, Row, styles, Text as Words } from '.';
import { ChevronRight } from './icons';
import { badgeText, labelScale } from './tab-size';

/** The current tab's word is a shade of the app's colour that reads on white. */
const LOOK = {
  customer: { ink: colors.orangeText, press: colors.orangeTint },
  business: { ink: colors.charcoal, press: colors.yellowTint },
  rider: { ink: colors.greenDark, press: colors.greenTint },
} as const;
/** Wider than this, as on a tablet, the tabs stay together in the middle. */
const WIDEST = 560;
/** The filled shape behind the current tab's icon. */
const MARK = { width: 56, height: 32, top: 8 };

export interface Tab {
  icon: LucideIcon;
  label: string;
  /** How many things wait there. Nothing shows for none. */
  count?: number | undefined;
  /** What the number counts, for a screen reader: "2 new orders". */
  counted?: string;
}

/** While somebody types, the keyboard takes the room and the tabs would only sit on top of it. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const on = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const off = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      on.remove();
      off.remove();
    };
  }, []);
  return typing;
}

/** Where the mark is. It slides there on the phone's own animation thread, or jumps if movement is switched off. */
function useSlide(to: number) {
  const [x] = useState(() => new Animated.Value(to));
  const still = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      still.current = on;
    });
  }, []);
  useEffect(() => {
    if (still.current) return x.setValue(to);
    const slide = Animated.timing(x, {
      toValue: to,
      duration: 200,
      useNativeDriver: Platform.OS !== 'web',
    });
    slide.start();
    return () => slide.stop();
  }, [to, x]);
  return x;
}

/** The bar at the bottom of all three apps. What is on it belongs to each app. */
export function TabBar({
  role,
  tabs,
  above,
  state,
  emitter,
  navigateToTab,
}: BottomTabBarProps & {
  role: Role;
  tabs: Record<string, Tab>;
  /** Something that has to stay in reach on every tab, such as the delivery being made. Gets the tab that is open. */
  above?: (current: string) => ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const typing = useTyping();
  const shown = state.routes.flatMap((route) => {
    const tab = tabs[route.name];
    return tab ? [{ route, tab }] : [];
  });
  const current = state.routes[state.index]!;
  const each = Math.min(width - insets.left - insets.right, WIDEST) / shown.length;
  const at = shown.findIndex((s) => s.route.key === current.key);
  const x = useSlide(at * each + (each - MARK.width) / 2);
  const look = { ...LOOK[role], ...chosen[role] };
  const word = LOOK[role].ink;
  const largest = labelScale(
    each,
    shown.map((s) => s.tab.label),
  );
  if (typing) return null;
  return (
    <View style={{ backgroundColor: colors.cream }}>
      {above?.(current.name)}
      <View
        style={{
          alignItems: 'center',
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: Math.max(6, insets.bottom),
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          backgroundColor: colors.white,
          boxShadow: '0px -3px 14px rgba(32, 33, 36, 0.10)',
        }}
      >
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', width: each * shown.length }}>
          <Animated.View
            style={{
              position: 'absolute',
              top: MARK.top,
              left: 0,
              width: MARK.width,
              height: MARK.height,
              borderRadius: MARK.height / 2,
              backgroundColor: look.fill,
              transform: [{ translateX: x }],
            }}
          />
          {shown.map(({ route, tab }) => {
            const on = route.key === current.key;
            const Icon = tab.icon;
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={[tab.label, tab.count ? tab.counted : ''].filter(Boolean).join(', ')}
                android_ripple={{ color: look.press, borderless: true, radius: 40 }}
                onPress={() => {
                  // Pressed again, the open page goes back to its top.
                  const event = emitter.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (!on && !event.defaultPrevented) navigateToTab(route.key);
                }}
                style={({ pressed }) => [
                  { flex: 1, minHeight: 64, paddingTop: MARK.top, alignItems: 'center', gap: 3 },
                  pressed && Platform.OS !== 'android' && styles.pressed,
                ]}
              >
                <View style={{ height: MARK.height, justifyContent: 'center' }}>
                  <Icon size={24} color={on ? look.ink : colors.muted} strokeWidth={on ? 2.25 : 1.75} />
                  <Count n={tab.count} />
                </View>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={Math.max(1, largest)}
                  style={{
                    fontFamily: on ? font.bold : font.medium,
                    fontSize: 12 * Math.min(1, largest),
                    lineHeight: 16,
                    color: on ? word : colors.muted,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

/** A number on the corner of an icon. The words for it belong to the button it is on. */
export const Count = ({ n }: { n: number | undefined }) =>
  n ? (
    <View
      accessible={false}
      style={{
        position: 'absolute',
        top: -3,
        left: 13,
        minWidth: 20,
        height: 20,
        paddingHorizontal: 4,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: colors.white,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.redDark,
      }}
    >
      <Text
        allowFontScaling={false}
        style={{ fontFamily: font.bold, fontSize: 11, lineHeight: 14, color: colors.white }}
      >
        {badgeText(n)}
      </Text>
    </View>
  ) : null;

/** The way back to something under way, just above the tabs. */
export function Strip({
  icon: Icon,
  title,
  note,
  tint,
  ink = colors.charcoal,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  note?: string;
  tint: string;
  ink?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, note].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minHeight: 48,
          marginHorizontal: 10,
          marginVertical: 8,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 14,
          backgroundColor: tint,
        },
        pressed && { opacity: 0.85 },
      ]}
    >
      <Icon size={24} color={ink} />
      <View style={{ flex: 1 }}>
        <Words v="strong" color={ink} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {title}
        </Words>
        {note && (
          <Words v="tiny" color={ink} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {note}
          </Words>
        )}
      </View>
      <ChevronRight size={22} color={ink} />
    </Pressable>
  );
}

/** The top of a page behind a tab: its name on the left, and at most two small things on the right. */
export const TabHead = ({
  title,
  children,
  below,
}: {
  title: string;
  children?: ReactNode;
  /** Small, under the name. */
  below?: ReactNode;
}) => (
  <Row style={{ minHeight: 44, alignItems: 'flex-start' }}>
    <View style={{ flex: 1 }}>
      <View style={{ minHeight: 44, justifyContent: 'center' }}>
        <Words v="h1" numberOfLines={1}>
          {title}
        </Words>
      </View>
      {below}
    </View>
    <View style={{ minHeight: 44, justifyContent: 'center' }}>{children}</View>
  </Row>
);

import type { Role } from '@kiosk/shared-types';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '.';

/** Readable on white, which the plain orange and yellow aren't. */
const INK = { customer: colors.orangeText, business: colors.yellowText, rider: colors.greenDark } as const;
const TINT = { customer: colors.orangeTint, business: colors.yellowTint, rider: colors.greenTint } as const;

/** The bar in the designs: the current tab is in the app's colour, bold, with a tint behind its icon. */
export const tabBar = (role: Role, tabs: () => Record<string, { icon: LucideIcon; label: string }>) =>
  function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
    const insets = useSafeAreaInsets();
    // Asked for each time, so the words follow the chosen language.
    const shown = tabs();
    return (
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          paddingTop: 6,
          paddingHorizontal: 6,
          paddingBottom: Math.max(14, insets.bottom),
          backgroundColor: colors.white,
          borderTopWidth: 1,
          borderColor: colors.line,
        }}
      >
        {state.routes.map((route, i) => {
          const tab = shown[route.name];
          if (!tab) return null;
          const on = state.index === i;
          const Icon = tab.icon;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tab.label}
              onPress={() => {
                const event = emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!on && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={{ flex: 1, minHeight: 60, alignItems: 'center', gap: 3 }}
            >
              <View
                style={{
                  width: 56,
                  height: 32,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? TINT[role] : 'transparent',
                }}
              >
                <Icon size={21} color={on ? INK[role] : colors.muted} />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontFamily: on ? font.bold : font.medium,
                  fontSize: 11,
                  color: on ? INK[role] : colors.muted,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  };

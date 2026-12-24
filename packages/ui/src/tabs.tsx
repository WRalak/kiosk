import { roleColors } from '@kiosk/design-tokens';
import type { Role } from '@kiosk/shared-types';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '.';

/** The bar in the designs: a pill in the role's colour behind the current tab's icon. */
export const tabBar = (role: Role, tabs: () => Record<string, { icon: LucideIcon; label: string }>) =>
  function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
    const insets = useSafeAreaInsets();
    // Asked for each time, so the words follow the chosen language.
    const shown = tabs();
    // The two work apps have a dark bar, so nobody mistakes them for the shopping one.
    const dark = role !== 'customer';
    const quiet = dark ? '#C9CCD1' : colors.muted;
    return (
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          paddingTop: 6,
          paddingHorizontal: 6,
          paddingBottom: Math.max(14, insets.bottom),
          backgroundColor: dark ? colors.charcoal : colors.white,
          borderTopWidth: dark ? 0 : 1,
          borderColor: colors.line,
          ...(dark && { borderTopLeftRadius: 24, borderTopRightRadius: 24 }),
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
                  backgroundColor: on ? roleColors[role].background : 'transparent',
                }}
              >
                <Icon size={20} color={on ? roleColors[role].text : quiet} />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontFamily: on ? font.bold : font.medium,
                  fontSize: 11,
                  color: on ? (dark ? colors.white : colors.charcoal) : quiet,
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

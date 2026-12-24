import { roleColors } from '@kiosk/design-tokens';
import type { Role } from '@kiosk/shared-types';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t, type Key } from '@/i18n';
import { colors, font } from './ui';

/** The bar in the designs: a pill in the role's colour behind the current tab's icon. */
export const tabBar = (role: Role, tabs: Record<string, { icon: LucideIcon; label: Key }>) =>
  function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
    const insets = useSafeAreaInsets();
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
          const tab = tabs[route.name];
          if (!tab) return null;
          const on = state.index === i;
          const Icon = tab.icon;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t(tab.label)}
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
                <Icon size={20} color={on ? roleColors[role].text : colors.muted} />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontFamily: on ? font.bold : font.medium,
                  fontSize: 11,
                  color: on ? colors.charcoal : colors.muted,
                }}
              >
                {t(tab.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  };

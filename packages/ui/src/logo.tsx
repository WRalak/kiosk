import { View } from 'react-native';
import { colors, font, Picture, Text } from '.';
import { logo } from './brand';

/** The bag and the name beside it. */
export const Logo = ({ size = 40, color = colors.ink }: { size?: number; color?: string }) => (
  <View
    accessible
    accessibilityRole="image"
    accessibilityLabel="KIOSK"
    style={{ flexDirection: 'row', alignItems: 'center', gap: size / 5 }}
  >
    <Picture
      source={logo}
      size={size}
      round={0}
      contain
      style={{ width: size * 1.22, backgroundColor: 'transparent' }}
    />
    <Text
      maxFontSizeMultiplier={1}
      color={color}
      style={{ fontFamily: font.heavy, fontSize: size * 0.72, lineHeight: size * 0.95 }}
    >
      KIOSK
    </Text>
  </View>
);

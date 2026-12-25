import { APP } from '@kiosk/api-client/config';
import {
  across,
  BAG,
  BRANDS,
  LOGO_BOX,
  MARKS,
  WORDS,
  type Brand,
  type Shape,
} from '@kiosk/design-tokens/logo';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '.';

const [, TOP, , H] = LOGO_BOX;
const draw = (shapes: readonly Shape[], color: string) =>
  shapes.map(({ d, stroke }) => (
    <Path
      key={d}
      d={d}
      {...(stroke
        ? {
            stroke: color,
            strokeWidth: stroke,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            fill: 'none',
          }
        : { fill: color })}
    />
  ));

/** The bag alone. `size` is its height. */
export function Mark({
  brand = APP,
  size = 40,
  bag = BRANDS[brand].bag,
  symbol = BRANDS[brand].symbol,
}: {
  brand?: Brand;
  size?: number;
  bag?: string;
  symbol?: string;
}) {
  const { behind, symbol: on, detail = [] } = MARKS[brand];
  const [left, width] = across(brand);
  return (
    <Svg width={(size * width) / H} height={size} viewBox={`${left} ${TOP} ${width} ${H}`}>
      {draw([...behind, ...BAG], bag)}
      {draw(on, symbol)}
      {draw(detail, bag)}
    </Svg>
  );
}

/** This app's logo: its bag, KIOSK, and the app's name. On a colour, say what the bag, symbol and words are. */
export function Logo({
  size = 40,
  color = colors.charcoal,
  ...mark
}: {
  size?: number;
  color?: string;
  bag?: string;
  symbol?: string;
}) {
  const { name, word } = BRANDS[APP];
  const { width, path } = WORDS.KIOSK;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: size / 5 }}
    >
      <Mark size={size} {...mark} />
      <Svg width={(size * 0.8 * width) / 240} height={size * 0.8} viewBox={`0 -149 ${width} 240`}>
        <Path d={path} fill={color} />
        {word && <Path d={WORDS[word].path} fill={color} transform="translate(4 86) scale(1.25)" />}
      </Svg>
    </View>
  );
}

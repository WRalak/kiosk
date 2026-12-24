import type { BusinessCard } from '@kiosk/validation';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { colors, Picture } from '.';
import { CATEGORY_ART, picture } from './art';
import { Store } from './icons';

/** A shop without a cover photo gets its category's picture, never another shop's sign. */
export function Cover({
  business,
  height,
  round = 18,
}: {
  business: Pick<BusinessCard, 'cover' | 'category'>;
  height: number;
  round?: number;
}) {
  const cover = picture(business.cover, 'large');
  const source = cover ?? CATEGORY_ART[business.category];
  return (
    <View
      style={{
        height,
        borderRadius: round,
        overflow: 'hidden',
        backgroundColor: colors.sand,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {source ? (
        <Image
          source={source}
          accessible={false}
          contentFit={cover ? 'cover' : 'contain'}
          style={{ width: '100%', height: cover ? '100%' : '75%' }}
        />
      ) : (
        <Store size={48} color={colors.muted} />
      )}
    </View>
  );
}

export const ProductPicture = ({
  image,
  size,
  plain = false,
}: {
  image: string | null;
  size: number;
  /** No tinted background. */
  plain?: boolean;
}) => {
  // Two or more pixels to a point on nearly every phone.
  const source = picture(image, size > 200 ? 'large' : 'small');
  return source ? (
    <Picture source={source} size={size} contain style={plain ? { backgroundColor: 'transparent' } : null} />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 12,
        backgroundColor: colors.sand,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Store size={size / 3} color={colors.muted} />
    </View>
  );
};

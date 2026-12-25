import type { BusinessCard } from '@kiosk/validation';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { colors, Picture } from '.';
import { CATEGORY_PHOTO, example, ownPhoto, picture } from './art';
import { Store } from './icons';

/** A shop without a cover photo gets a photo of what its kind of shop sells, never another shop's sign. */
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
  const source = ownPhoto([business.cover]) ? cover : (CATEGORY_PHOTO[business.category] ?? cover);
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
          contentFit="cover"
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <Store size={48} color={colors.muted} />
      )}
    </View>
  );
}

export const ProductPicture = ({
  image,
  name,
  size,
  plain = false,
  wide = false,
}: {
  image: string | null;
  /** The product's name, to find an example photo by when the shop has added none. */
  name?: string;
  size: number;
  /** No tinted background. */
  plain?: boolean;
  /** An example photo fills the width it is given. */
  wide?: boolean;
}) => {
  // Two or more pixels to a point on nearly every phone.
  const taken = picture(image, size > 200 ? 'large' : 'small');
  const sample = ownPhoto([image]) ? null : example(name);
  const source = sample ?? taken;
  return source ? (
    <Picture
      source={source}
      size={size}
      contain={!sample}
      style={[plain && { backgroundColor: 'transparent' }, wide && sample !== null && { width: '100%' }]}
    />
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

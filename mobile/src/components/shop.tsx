import type { Category } from '@kiosk/shared-types';
import { formatKsh } from '@kiosk/utilities';
import { adsResponse, okResponse, type AdPlacement, type BusinessCard } from '@kiosk/validation';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Motorbike, Clock, Star, Store } from '@/components/icons';
import { memo, useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { CATEGORY_ART, picture } from '@/lib/art';
import { needsClearing, type Line, type Shop } from '@/lib/basket';
import { nearParam, useChosenAddress } from '@/lib/data';
import { useRoleQuery } from '@/lib/query';
import { useBasket } from '@/stores/basket';
import { Badge, colors, Confirm, Picture, Row, Text } from './ui';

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

export const place = (b: BusinessCard) =>
  [
    t(`category.${b.category}`),
    b.estate,
    b.distanceKm === null ? null : `${Math.max(0.1, b.distanceKm).toFixed(1)} km`,
  ]
    .filter(Boolean)
    .join(' · ');
const fee = (amount: number) => (amount ? formatKsh(amount) : t('store.free'));

export const ShopCard = memo(function ShopCard({
  business,
  showOffer = true,
  sponsored,
  productId,
}: {
  business: BusinessCard;
  showOffer?: boolean;
  /** Called when a paid placement is opened. Paid placements always carry the label. */
  sponsored?: () => void;
  /** Opens one product of the shop instead of the shop. */
  productId?: string | null;
}) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        sponsored && t('ad.label'),
        business.name,
        place(business),
        business.openNow ? t('store.open') : t('store.closed'),
        business.offer,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => {
        sponsored?.();
        router.push(
          productId
            ? { pathname: '/customer/product/[id]', params: { id: productId, shop: business.id } }
            : `/customer/store/${business.id}`,
        );
      }}
      style={{ gap: 8 }}
    >
      <View>
        <Cover business={business} height={150} />
        <View style={{ position: 'absolute', left: 10, right: 10, top: 10, flexDirection: 'row', gap: 6 }}>
          {sponsored && <Badge tone="sand" label={t('ad.label')} />}
          {!business.openNow && <Badge tone="sand" label={t('store.closed')} />}
          {showOffer && business.offer && <Badge tone="dark" label={business.offer} />}
        </View>
      </View>
      <Row gap={8} style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text v="name">{business.name}</Text>
          <Text v="small" style={{ marginTop: 1 }}>
            {place(business)}
          </Text>
        </View>
        <Row gap={4} style={{ minHeight: 21 }}>
          <Star size={14} color={colors.orangeText} />
          <Text v="small" bold color={colors.charcoal}>
            {business.rating?.toFixed(1) ?? t('store.new')}
          </Text>
        </Row>
      </Row>
      <Row gap={12}>
        <Row gap={4}>
          <Clock size={14} color={colors.muted} />
          <Text v="tiny">{t('common.minutes', business.minutes)}</Text>
        </Row>
        <Row gap={4}>
          <Motorbike size={14} color={colors.muted} />
          <Text v="tiny">{fee(business.deliveryFee)}</Text>
        </Row>
      </Row>
    </Pressable>
  );
});

/** Paid placements, if advertising is switched on. Nothing is shown, and no space is left, when it isn't. */
export function Sponsored({ placement, category }: { placement: AdPlacement; category?: Category }) {
  const { estate } = useChosenAddress();
  const ads = useRoleQuery(['ads', placement, category, estate], () =>
    api(
      'GET',
      `/v1/catalog/ads?placement=${placement}&${nearParam(estate)}${category ? `&category=${category}` : ''}`,
      adsResponse,
    ),
  );
  return (ads.data?.ads ?? []).map((ad) => (
    <ShopCard
      key={ad.id}
      business={ad.business}
      productId={ad.productId}
      sponsored={() => void api('POST', `/v1/catalog/ads/${ad.id}/click`, okResponse).catch(() => {})}
    />
  ));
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

/** Adds to the basket, asking first if it holds another business's items. Render `dialog` on the screen. */
export function useAddToBasket(done?: () => void): {
  add: (shop: Shop, line: Line) => void;
  dialog: ReactElement | null;
} {
  // Only the shop's name matters here, so adding one thing doesn't draw the whole page again.
  const current = useBasket((s) => s.shop?.name);
  const [waiting, setWaiting] = useState<{ shop: Shop; line: Line } | null>(null);
  const put = (shop: Shop, line: Line) => {
    useBasket.getState().add(shop, line);
    done?.();
  };
  return {
    add: (shop, line) =>
      needsClearing(useBasket.getState(), shop.id) ? setWaiting({ shop, line }) : put(shop, line),
    dialog: waiting && (
      <Confirm
        open
        danger={false}
        title={t('product.clearTitle')}
        body={t('product.clearBody', { shop: current ?? '', next: waiting.shop.name })}
        yes={t('product.clear')}
        onClose={() => setWaiting(null)}
        onYes={() => {
          setWaiting(null);
          put(waiting.shop, waiting.line);
        }}
      />
    ),
  };
}

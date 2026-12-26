import type { Category } from '@kiosk/shared-types';
import { formatMoney } from '@kiosk/utilities';
import { adsResponse, okResponse, type AdPlacement, type BusinessCard } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Motorbike, Clock, Star } from '@kiosk/ui/icons';
import { memo, useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { categoryName } from '@kiosk/ui/category';
import { Cover, ProductPicture } from '@kiosk/ui/product';
import { needsClearing, type CatalogProduct, type Line, type Shop } from '@/lib/basket';
import { askFrom, useChosenAddress } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';
import { momentText, OpenBadge, stateName } from '@kiosk/ui/hours';
import { useBasket } from '@/stores/basket';
import { Badge, colors, Confirm, Row, Text } from '@kiosk/ui';

export const place = (b: BusinessCard) =>
  [
    categoryName(b.category),
    b.estate,
    b.distanceKm === null ? null : `${Math.max(0.1, b.distanceKm).toFixed(1)} km`,
  ]
    .filter(Boolean)
    .join(' · ');
const fee = (b: BusinessCard) =>
  b.delivers === false ? t('store.pickupOnly') : b.deliveryFee ? formatMoney(b.deliveryFee) : t('store.free');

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
        stateName(business.status),
        business.offer,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => {
        sponsored?.();
        router.push(
          productId
            ? { pathname: '/product/[id]', params: { id: productId, shop: business.id } }
            : `/store/${business.id}`,
        );
      }}
      style={{ gap: 8 }}
    >
      <View>
        <Cover business={business} height={150} />
        <View style={{ position: 'absolute', left: 10, right: 10, top: 10, flexDirection: 'row', gap: 6 }}>
          {sponsored && <Badge tone="sand" label={t('ad.label')} />}
          {business.status !== 'open' && <OpenBadge status={business.status} />}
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
          <Text v="tiny">{fee(business)}</Text>
        </Row>
      </Row>
      {!business.openNow && business.opens && (
        <Text v="small" color={colors.charcoal}>
          {t('hours.opens', { when: momentText(business.opens) })}
        </Text>
      )}
    </Pressable>
  );
});

/** Half as wide as the page, for the rails on the home page. */
export const SmallShop = memo(function SmallShop({ business }: { business: BusinessCard }) {
  const router = useRouter();
  const about = [
    business.rating?.toFixed(1) ?? t('store.new'),
    business.distanceKm !== null && `${Math.max(0.1, business.distanceKm).toFixed(1)} km`,
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        business.name,
        place(business),
        stateName(business.status),
        business.offer,
        t('common.minutes', business.minutes),
        fee(business),
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push(`/store/${business.id}`)}
      style={{
        flexGrow: 1,
        flexBasis: '46%',
        maxWidth: '50%',
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: colors.white,
      }}
    >
      <Cover business={business} height={96} round={0} />
      <View style={{ position: 'absolute', left: 8, top: 8, right: 8, flexDirection: 'row' }}>
        {business.status !== 'open' ? (
          <OpenBadge status={business.status} />
        ) : (
          business.offer && <Badge tone="dark" label={business.offer} />
        )}
      </View>
      <View style={{ padding: 10, gap: 3, flex: 1 }}>
        <Text v="name" numberOfLines={2} style={{ flex: 1 }}>
          {business.name}
        </Text>
        <Row gap={4}>
          <Star size={14} color={colors.orangeText} />
          <Text v="tiny" bold color={colors.charcoal} style={{ flex: 1 }}>
            {about.join(' · ')}
          </Text>
        </Row>
        <Text v="tiny">{`${t('common.minutes', business.minutes)} · ${fee(business)}`}</Text>
      </View>
    </Pressable>
  );
});

/** Paid placements, if advertising is switched on. Nothing is shown, and no space is left, when it isn't. */
export function Sponsored({ placement, category }: { placement: AdPlacement; category?: Category }) {
  const { spot } = useChosenAddress();
  const ads = useLoad(['ads', placement, category, spot], async () =>
    api(
      'GET',
      `/v1/catalog/ads?placement=${placement}&${await askFrom()}${category ? `&category=${category}` : ''}`,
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

/** A product with its shop, in a list. Opens the product. */
export const ProductRow = memo(function ProductRow({ product: p }: { product: CatalogProduct }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/product/[id]', params: { id: p.id, shop: p.businessId } })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 18,
        backgroundColor: colors.white,
      }}
    >
      <ProductPicture image={p.images[0] ?? null} name={p.name} size={56} />
      <View style={{ flex: 1 }}>
        <Text v="strong">{p.name}</Text>
        <Text v="tiny" style={{ marginTop: 2 }}>
          {p.businessName}
        </Text>
      </View>
      <Text v="strong">{p.inStock ? formatMoney(p.price) : t('store.soldOut')}</Text>
    </Pressable>
  );
});

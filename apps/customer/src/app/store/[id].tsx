import { formatMoney } from '@kiosk/utilities';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Clock, Heart, MessageCircle, Plus, Store, Tag, Users } from '@kiosk/ui/icons';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { api } from '@kiosk/api-client';
import { groupResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignIn } from '@/components/guest';
import { Cover, ProductPicture } from '@kiosk/ui/product';
import { place, useAddToBasket } from '@/components/shop';
import { Bone, Bones, Loaded, message, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import {
  Button,
  Card,
  Chip,
  Chips,
  colors,
  ErrorText,
  font,
  Footer,
  IconButton,
  listPace,
  Press,
  Row,
  Sheet,
  styles,
  Text,
} from '@kiosk/ui';
import { ClosedCard, HoursCard, OpenBadge, openingText } from '@kiosk/ui/hours';
import { countItems, t } from '@/i18n';
import { itemCount, itemsTotal, makeLine, type CatalogProduct } from '@/lib/basket';
import {
  canOrder,
  useChosenAddress,
  useFavourites,
  useProducts,
  useSaveFavourite,
  useStore,
} from '@/lib/data';
import { useBasket } from '@/stores/basket';
import { useSession } from '@kiosk/authentication';

export default function Storefront() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const store = useStore(id);
  const { estate } = useChosenAddress();
  const products = useProducts(id);
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const favourites = useFavourites();
  const save = useSaveFavourite({ id });
  const group = useMutation({
    mutationFn: () => api('POST', '/v1/customer/groups', groupResponse, { businessId: id }),
    onSuccess: (g) => router.push({ pathname: '/group/[code]', params: { code: g.code } }),
  });
  const [section, setSection] = useState<string | null>(null);
  const { add, dialog } = useAddToBasket();

  const stored = favourites.data?.businesses.some((b) => b.id === id) ?? false;
  const saved = save.isPending ? save.variables : stored;
  const shown = rowsOf(products, (d) => d.products.filter((p) => !section || p.section === section));

  const s = store.data;
  const open = canOrder(s);
  const [hours, setHours] = useState(false);
  // The same function until the shop itself changes, so adding one thing draws one thing again.
  const latest = useRef(add);
  useEffect(() => void (latest.current = add));
  const choose = useCallback(
    (p: CatalogProduct) => {
      // Anything with a choice to make opens its own page.
      if (
        !s ||
        p.variants.length ||
        p.addons.length ||
        p.prescription ||
        p.ageRestricted ||
        p.measurements.length
      )
        router.push({ pathname: '/product/[id]', params: { id: p.id, shop: id } });
      else latest.current({ id: s.id, name: s.name, cover: s.cover }, makeLine(p, { addons: [], qty: 1 }));
    },
    [id, router, s],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.cream }}>
      <FlatList
        data={s ? shown : []}
        keyExtractor={(p) => p.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 10, paddingHorizontal: 16 }}
        contentContainerStyle={{ gap: 10, paddingBottom: 20 }}
        renderItem={({ item }) => <ProductTile product={item} shop={id} onAdd={choose} open={open} />}
        {...listPace}
        ListEmptyComponent={
          <>
            {s && (
              <View style={{ paddingHorizontal: 16 }}>
                <NoRows
                  query={products}
                  bones={<Bones of="tile" count={4} />}
                  none={<Notice icon={Store} title={t('store.empty')} body={t('store.emptyBody')} />}
                />
              </View>
            )}
          </>
        }
        ListHeaderComponent={
          <Loaded
            query={store}
            bones={
              <View style={{ gap: 14 }}>
                <Bone height={200} round={0} />
                <View style={{ paddingHorizontal: 16, gap: 14 }}>
                  <Bone height={26} width="70%" />
                  <Bone height={60} round={20} />
                </View>
              </View>
            }
          >
            {(s) => (
              <>
                <Cover business={s} height={200 + insets.top} round={0} />
                <View style={{ padding: 16, gap: 14 }}>
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Text v="h2">{s.name}</Text>
                      <Text>{`${place(s)} · ${s.landmark}`}</Text>
                    </View>
                    <OpenBadge status={s.hours.status} />
                  </Row>
                  <Row gap={8} style={{ alignItems: 'stretch' }}>
                    {[
                      s.rating === null
                        ? [t('store.new'), t('store.noRatings')]
                        : [`${s.rating.toFixed(1)}★`, t('store.ratings', { n: s.ratingCount })],
                      [`${s.minutes.from}–${s.minutes.to}`, t('store.minutes')],
                      s.delivers === false
                        ? ['–', t('store.delivery')]
                        : [s.deliveryFee ? formatMoney(s.deliveryFee) : t('store.free'), t('store.delivery')],
                      [formatMoney(s.minOrder), t('store.minOrder')],
                    ].map(([value, label]) => (
                      <Card
                        key={label}
                        pad={10}
                        gap={2}
                        style={{ flexGrow: 1, flexBasis: 'auto', paddingHorizontal: 8 }}
                      >
                        <Text
                          v="name"
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          style={{ fontFamily: font.heavy, fontSize: 15 }}
                        >
                          {value}
                        </Text>
                        <Text v="tiny" style={{ fontSize: 11 }}>
                          {label}
                        </Text>
                      </Card>
                    ))}
                  </Row>
                  {s.openNow ? (
                    <Text v="small">{openingText(s.hours)}</Text>
                  ) : (
                    <ClosedCard
                      of={s.hours}
                      more={t(s.hours.takesScheduled ? 'store.canSchedule' : 'store.canBrowse')}
                    />
                  )}
                  {s.delivers === false && (
                    <Card tint={colors.orangeTint} pad={12}>
                      <Text v="small" bold color={colors.charcoal}>
                        {t(s.deliveryModes.includes('pickup') ? 'store.notHere' : 'store.notHereAtAll', {
                          estate,
                        })}
                      </Text>
                    </Card>
                  )}
                  {s.deliveryHours && (
                    <Text v="small">
                      {t('store.deliveryHours', { from: s.deliveryHours.from, to: s.deliveryHours.to })}
                    </Text>
                  )}
                  {s.areas.length > 0 && (
                    <Text v="small">{t('store.areas', { areas: s.areas.join(', ') })}</Text>
                  )}
                  {s.offers.map((offer) => (
                    <Card key={offer} tint={colors.orangeTint} pad={12}>
                      <Row>
                        <Tag size={18} color={colors.orangeText} />
                        <Text v="small" bold color={colors.charcoal} style={{ flex: 1 }}>
                          {offer}
                        </Text>
                      </Row>
                    </Card>
                  ))}
                  <Button
                    small
                    kind="quiet"
                    icon={Clock}
                    label={t('hours.title')}
                    onPress={() => setHours(true)}
                  />
                  {s.returnsPolicy && (
                    <Card pad={12} gap={4}>
                      <Text v="label">{t('product.returns')}</Text>
                      <Text v="small">{s.returnsPolicy}</Text>
                    </Card>
                  )}
                  <Row style={{ alignItems: 'stretch' }}>
                    <Button
                      small
                      kind="outline"
                      icon={Users}
                      style={{ flex: 1 }}
                      label={t('group.start')}
                      busy={group.isPending}
                      disabled={!canOrder(s)}
                      onPress={() => (signedIn ? group.mutate() : signIn())}
                    />
                    <IconButton
                      icon={MessageCircle}
                      size={20}
                      label={t('store.share')}
                      onPress={() =>
                        void shareOnWhatsApp(t('store.shareText', { shop: s.name, estate: s.estate }))
                      }
                    />
                  </Row>
                  {group.error && <ErrorText>{message(group.error)}</ErrorText>}
                  {s.sections.length > 1 && (
                    <Chips>
                      <Chip label={t('store.all')} on={section === null} onPress={() => setSection(null)} />
                      {s.sections.map((name) => (
                        <Chip
                          key={name}
                          label={name}
                          on={section === name}
                          onPress={() => setSection(name)}
                        />
                      ))}
                    </Chips>
                  )}
                </View>
              </>
            )}
          </Loaded>
        }
      />
      <Row
        style={{
          position: 'absolute',
          top: 18 + insets.top,
          left: 16,
          right: 16,
          justifyContent: 'space-between',
        }}
      >
        <IconButton
          icon={ChevronLeft}
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        />
        <IconButton
          icon={Heart}
          size={20}
          label={t(saved ? 'store.unsave' : 'store.save')}
          onPress={() => (signedIn ? save.mutate(!saved) : signIn())}
          style={saved ? { backgroundColor: colors.orange } : null}
        />
      </Row>
      <BasketBar shop={id} />
      <Sheet open={hours} onClose={() => setHours(false)} title={s?.name ?? ''}>
        {s && <Text>{openingText(s.hours)}</Text>}
        {s && <HoursCard hours={s.hours} />}
      </Sheet>
      {dialog}
    </View>
  );
}

/** On its own, so the menu isn't drawn again each time the basket changes. */
function BasketBar({ shop }: { shop: string }) {
  const router = useRouter();
  const basket = useBasket();
  if (basket.shop?.id !== shop || !basket.lines.length) return null;
  return (
    <Footer>
      <Button
        kind="orange"
        label={t('store.basket', {
          items: countItems(itemCount(basket)),
          total: formatMoney(itemsTotal(basket)),
        })}
        onPress={() => router.push('/basket')}
      />
    </Footer>
  );
}

const ProductTile = memo(function ProductTile({
  product: p,
  shop,
  onAdd,
  open,
}: {
  product: CatalogProduct;
  shop: string;
  onAdd: (product: CatalogProduct) => void;
  /** Off while the shop takes no orders. It can still be looked at. */
  open: boolean;
}) {
  const router = useRouter();
  return (
    <View
      style={{
        // Two to a row, whatever the screen width.
        flexBasis: '46%',
        flexGrow: 1,
        maxWidth: '48.6%',
        gap: 6,
        padding: 10,
        borderRadius: 18,
        backgroundColor: colors.white,
        opacity: p.inStock ? 1 : 0.6,
      }}
    >
      <Press
        accessibilityRole="button"
        accessibilityLabel={`${p.name}, ${formatMoney(p.price)}`}
        onPress={() => router.push({ pathname: '/product/[id]', params: { id: p.id, shop } })}
        style={{ gap: 6 }}
      >
        <View
          style={{
            height: 100,
            borderRadius: 12,
            overflow: 'hidden',
            backgroundColor: colors.sand,
            alignItems: 'center',
          }}
        >
          <ProductPicture image={p.images[0] ?? null} name={p.name} size={100} wide />
        </View>
        <Text color={colors.charcoal} numberOfLines={2} style={{ fontFamily: font.semibold, lineHeight: 20 }}>
          {p.name}
        </Text>
      </Press>
      <Row gap={6} style={{ minHeight: 36, marginTop: 'auto' }}>
        <View
          style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 }}
        >
          <Text v="name" style={{ fontFamily: font.heavy, fontSize: 15 }}>
            {p.inStock ? formatMoney(p.price) : t('store.soldOut')}
          </Text>
          {p.inStock && p.wasPrice !== null && (
            <Text v="tiny" style={{ textDecorationLine: 'line-through' }}>
              {p.wasPrice}
            </Text>
          )}
        </View>
        {p.inStock && open && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('store.add', { name: p.name })}
            hitSlop={6}
            onPress={() => onAdd(p)}
            style={({ pressed }) => [
              {
                width: 36,
                height: 36,
                borderRadius: 12,
                backgroundColor: colors.orange,
                alignItems: 'center',
                justifyContent: 'center',
              },
              pressed && styles.pressed,
            ]}
          >
            <Plus size={18} color={colors.charcoal} />
          </Pressable>
        )}
      </Row>
    </View>
  );
});

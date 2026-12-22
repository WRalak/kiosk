import { formatKsh } from '@kiosk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Heart, Plus, Store, Tag } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignIn } from '@/components/guest';
import { Cover, place, ProductPicture, useAddToBasket } from '@/components/shop';
import { Bone, Bones, Loaded, Notice } from '@/components/states';
import {
  Badge,
  Button,
  Card,
  Chip,
  Chips,
  colors,
  font,
  Footer,
  IconButton,
  Row,
  styles,
  Text,
} from '@/components/ui';
import { countItems, t } from '@/i18n';
import { itemCount, itemsTotal, makeLine, type CatalogProduct } from '@/lib/basket';
import { useFavourites, useProducts, useSaveFavourite, useStore } from '@/lib/data';
import { useBasket } from '@/stores/basket';
import { useSession } from '@/stores/session';

export default function Storefront() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const store = useStore(id);
  const products = useProducts(id);
  const basket = useBasket();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const favourites = useFavourites();
  const save = useSaveFavourite({ id });
  const [section, setSection] = useState<string | null>(null);
  const { add, dialog } = useAddToBasket();

  const stored = favourites.data?.businesses.some((b) => b.id === id) ?? false;
  const saved = save.isPending ? save.variables : stored;
  const mine = basket.shop?.id === id && basket.lines.length > 0;

  const choose = (p: CatalogProduct) => {
    const s = store.data;
    // Anything with a choice to make opens its own page.
    if (!s || p.variants.length || p.addons.length || p.prescription || p.ageRestricted)
      router.push({ pathname: '/customer/product/[id]', params: { id: p.id, shop: id } });
    else add({ id: s.id, name: s.name, cover: s.cover }, makeLine(p, { addons: [], qty: 1 }));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.cream }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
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
                  <Badge
                    tone={s.openNow ? 'green' : 'red'}
                    label={t(s.openNow ? 'store.open' : 'store.closed')}
                  />
                </Row>
                <Row gap={8} style={{ alignItems: 'stretch' }}>
                  {[
                    s.rating === null
                      ? [t('store.new'), t('store.noRatings')]
                      : [`${s.rating.toFixed(1)}★`, t('store.ratings', { n: s.ratingCount })],
                    [`${s.minutes.from}–${s.minutes.to}`, t('store.minutes')],
                    [s.deliveryFee ? formatKsh(s.deliveryFee) : t('store.free'), t('store.delivery')],
                    [formatKsh(s.minOrder), t('store.minOrder')],
                  ].map(([value, label]) => (
                    <Card key={label} pad={10} gap={2} style={{ flex: 1, paddingHorizontal: 8 }}>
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
                {!s.openNow && (
                  <Text v="small">{t('store.opens', { opens: s.opensAt, closes: s.closesAt })}</Text>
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
                {s.sections.length > 1 && (
                  <Chips>
                    <Chip label={t('store.all')} on={section === null} onPress={() => setSection(null)} />
                    {s.sections.map((name) => (
                      <Chip key={name} label={name} on={section === name} onPress={() => setSection(name)} />
                    ))}
                  </Chips>
                )}
              </View>
            </>
          )}
        </Loaded>
        {store.data && (
          <View style={{ paddingHorizontal: 16 }}>
            <Loaded
              query={products}
              bones={<Bones of="tile" count={4} />}
              isEmpty={(d) => !d.products.length}
              empty={<Notice icon={Store} title={t('store.empty')} body={t('store.emptyBody')} />}
            >
              {(d) => (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {d.products
                    .filter((p) => !section || p.section === section)
                    .map((p) => (
                      <ProductTile key={p.id} product={p} shop={id} onAdd={() => choose(p)} />
                    ))}
                </View>
              )}
            </Loaded>
          </View>
        )}
      </ScrollView>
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
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/customer/home'))}
        />
        <IconButton
          icon={Heart}
          size={20}
          label={t(saved ? 'store.unsave' : 'store.save')}
          onPress={() => (signedIn ? save.mutate(!saved) : signIn())}
          style={saved ? { backgroundColor: colors.orange } : null}
        />
      </Row>
      {mine && (
        <Footer>
          <Button
            kind="orange"
            label={t('store.basket', {
              items: countItems(itemCount(basket)),
              total: formatKsh(itemsTotal(basket)),
            })}
            onPress={() => router.push('/customer/basket')}
          />
        </Footer>
      )}
      {dialog}
    </View>
  );
}

function ProductTile({
  product: p,
  shop,
  onAdd,
}: {
  product: CatalogProduct;
  shop: string;
  onAdd: () => void;
}) {
  const router = useRouter();
  const [width, setWidth] = useState(140);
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.name}, ${formatKsh(p.price)}`}
        onPress={() => router.push({ pathname: '/customer/product/[id]', params: { id: p.id, shop } })}
        style={{ gap: 6 }}
      >
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{
            height: 100,
            borderRadius: 12,
            overflow: 'hidden',
            backgroundColor: colors.sand,
            alignItems: 'center',
          }}
        >
          <ProductPicture image={p.images[0] ?? null} size={Math.min(100, width)} />
        </View>
        <Text color={colors.charcoal} numberOfLines={2} style={{ fontFamily: font.semibold, lineHeight: 18 }}>
          {p.name}
        </Text>
      </Pressable>
      <Row gap={6} style={{ minHeight: 36, marginTop: 'auto' }}>
        <View
          style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 }}
        >
          <Text v="name" style={{ fontFamily: font.heavy, fontSize: 15 }}>
            {p.inStock ? formatKsh(p.price) : t('store.soldOut')}
          </Text>
          {p.inStock && p.wasPrice !== null && (
            <Text v="tiny" style={{ textDecorationLine: 'line-through' }}>
              {p.wasPrice}
            </Text>
          )}
        </View>
        {p.inStock && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('store.add', { name: p.name })}
            hitSlop={6}
            onPress={onAdd}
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
}

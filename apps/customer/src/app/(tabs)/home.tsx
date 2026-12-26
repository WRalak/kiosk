import { businessesResponse, type BusinessCard } from '@kiosk/validation';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { ChevronDown, LayoutGrid, MapPin, Search, Store } from '@kiosk/ui/icons';
import type { ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { BasketButton } from '@/components/basket-button';
import { useSignIn } from '@/components/guest';
import { SmallShop, Sponsored } from '@/components/shop';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { Button, Card, colors, font, Heading, Picture, Row, Screen, styles, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { CATEGORY_PHOTO } from '@kiosk/ui/art';
import { Logo } from '@kiosk/ui/logo';
import { useMarket } from '@kiosk/api-client/market';
import { categoryName, CategoryDot, Dot } from '@kiosk/ui/category';
import { api } from '@kiosk/api-client';
import { askFrom, useCategories, useChosenAddress } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';
import { useSession } from '@kiosk/authentication';

const RAIL = 4;
/** Two rows of four. The last one opens the rest. */
const ROUND = 8;

const Rail = ({ title, href, shops }: { title: string; href: Href; shops: BusinessCard[] }) => {
  const router = useRouter();
  return (
    <>
      <Heading title={title} onAll={() => router.navigate(href)} />
      <Pair shops={shops} />
    </>
  );
};
const Pair = ({ shops }: { shops: BusinessCard[] }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
    {shops.map((b) => (
      <SmallShop key={b.id} business={b} />
    ))}
  </View>
);

/** A white pill on the banner. */
const Pill = ({ label }: { label: string }) => (
  <View
    style={{
      alignSelf: 'flex-start',
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: colors.white,
    }}
  >
    <Text v="label">{label}</Text>
  </View>
);
/** The way to one category, or to all of them. */
const Round = ({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) => {
  // A quarter of a narrow phone is too little for the longest name at full size, and a name must not break in two.
  const fits = Math.min(1.2, useWindowDimensions().width / 360);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [{ width: '25%', alignItems: 'center', gap: 6 }, pressed && styles.pressed]}
    >
      {children}
      <Text
        v="tiny"
        center
        numberOfLines={2}
        maxFontSizeMultiplier={Math.max(1, fits)}
        color={colors.charcoal}
        style={{ fontFamily: font.medium, fontSize: 12 * Math.min(1, fits), lineHeight: 15 }}
      >
        {label}
      </Text>
    </Pressable>
  );
};

export default function Home() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const { address, recipient, estate, spot } = useChosenAddress();
  const shops = (key: string, query: string) =>
    [
      ['businesses', key, spot],
      async () => api('GET', `/v1/catalog/businesses?${await askFrom()}&${query}`, businessesResponse),
    ] as const;
  const near = useLoad(...shops('near', 'sort=nearest'));
  const popular = useLoad(...shops('popular', 'sort=rating'));
  const offers = useLoad(...shops('offers', 'offers=true'));
  const front = useCategories().data;
  const market = useMarket();
  const categories = front?.categories ?? market.categories;
  const more = categories.length > ROUND;
  const client = useQueryClient();
  const fetching = useIsFetching({ queryKey: ['businesses'] });

  const nearIds = new Set(near.data?.businesses.slice(0, RAIL).map((b) => b.id));
  const rest = (list: typeof popular) => (list.data?.businesses ?? []).filter((b) => !nearIds.has(b.id));
  const offerRail = rest(offers).slice(0, RAIL);
  const shown = new Set(offerRail.map((b) => b.id));
  const popularRail = rest(popular)
    .filter((b) => !shown.has(b.id))
    .slice(0, RAIL);

  return (
    <Screen
      head={{
        color: colors.orange,
        body: (
          <>
            <Row style={{ justifyContent: 'space-between' }}>
              <Logo size={40} bag={colors.warm} symbol={colors.orangeDeep} />
              <BasketButton />
            </Row>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/addresses')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
            >
              <MapPin size={22} color={colors.charcoal} />
              <View style={{ flexShrink: 1 }}>
                <Text v="tiny" color={colors.charcoal}>
                  {t(recipient ? 'people.sendingTo' : 'home.deliverTo')}
                </Text>
                <Text v="name" numberOfLines={1} style={{ fontFamily: font.heavy }}>
                  {recipient
                    ? `${recipient.name} · ${recipient.estate}`
                    : address
                      ? `${address.label} · ${address.estate}`
                      : estate}
                </Text>
              </View>
              <ChevronDown size={18} color={colors.charcoal} />
            </Pressable>
            <Pressable
              accessibilityRole="search"
              onPress={() => router.navigate('/explore')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                minHeight: 52,
                paddingHorizontal: 16,
                borderRadius: 16,
                backgroundColor: colors.white,
              }}
            >
              <Search size={20} color={colors.charcoal} />
              <Text style={{ fontFamily: font.medium, fontSize: 15 }}>{t('home.search')}</Text>
            </Pressable>
          </>
        ),
      }}
      refresh={{
        busy: fetching > 0 && near.data !== undefined,
        go: () => void client.invalidateQueries({ queryKey: ['businesses'] }),
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.navigate(
            front?.welcome ? '/explore' : { pathname: '/explore', params: { category: 'groceries' } },
          )
        }
      >
        <Card tint={colors.orangeDeep} pad={18}>
          <Row>
            <View style={{ flex: 1, gap: 12 }}>
              <Text v="h2" color={colors.white}>
                {front?.welcome?.title ?? t('home.banner')}
              </Text>
              <Pill
                label={
                  front?.welcome
                    ? t('home.promoBody', { code: front.welcome.code })
                    : `${t('home.shopNow')} →`
                }
              />
            </View>
            <Picture
              source={CATEGORY_PHOTO[front?.welcome ? 'restaurants' : 'mama_mboga']!}
              size={104}
              round={20}
            />
          </Row>
        </Card>
      </Pressable>
      {!signedIn && (
        <Card tint={colors.orangeTint}>
          <Text v="small" color={colors.charcoal}>
            {t('home.guest')}
          </Text>
          <Button small label={t('common.signIn')} onPress={signIn} />
        </Card>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginHorizontal: -10 }}>
        {categories.slice(0, more ? ROUND - 1 : ROUND).map((category) => (
          <Round
            key={category}
            label={categoryName(category)}
            onPress={() => router.navigate({ pathname: '/explore', params: { category } })}
          >
            <CategoryDot category={category} size={52} />
          </Round>
        ))}
        {more && (
          <Round label={t('common.seeAll')} onPress={() => router.navigate('/explore')}>
            <Dot icon={LayoutGrid} color={colors.charcoal} size={52} />
          </Round>
        )}
      </View>
      <Sponsored placement="home_banner" />
      <Sponsored placement="featured_store" />
      <Sponsored placement="featured_product" />
      <Heading title={t('home.near')} onAll={() => router.navigate('/explore?sort=nearest')} />
      <Loaded
        query={near}
        bones={<Bones of="shop" count={2} />}
        isEmpty={(d) => d.businesses.length === 0}
        empty={<Notice icon={Store} title={t('home.empty', { estate })} body={t('home.emptyBody')} />}
      >
        {(d) => <Pair shops={d.businesses.slice(0, RAIL)} />}
      </Loaded>
      {offerRail.length > 0 && <Rail title={t('home.offers')} href="/explore?offers=1" shops={offerRail} />}
      {popularRail.length > 0 && (
        <Rail title={t('home.popular')} href="/explore?sort=rating" shops={popularRail} />
      )}
    </Screen>
  );
}

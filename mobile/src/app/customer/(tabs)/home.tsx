import { CATEGORY_KEYS } from '@kiosk/shared-types';
import { businessesResponse } from '@kiosk/validation';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { MapPin, Search, Store } from '@/components/icons';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSignIn } from '@/components/guest';
import { ShopCard, Sponsored } from '@/components/shop';
import { Bones, Loaded, Notice } from '@/components/states';
import { Button, Card, colors, font, Picture, Row, Screen, styles, Text } from '@/components/ui';
import { t } from '@/i18n';
import { CATEGORY_ART } from '@/lib/art';
import { api } from '@/lib/api';
import { nearParam, useCategories, useChosenAddress } from '@/lib/data';
import { useRoleKey, useRoleQuery } from '@/lib/query';
import { useSession } from '@/stores/session';

const RAIL = 5;

function Rail({ title, href, children }: { title: string; href: Href; children: ReactNode }) {
  const router = useRouter();
  return (
    <>
      <Row>
        <Text v="h3" style={{ flex: 1 }}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('common.seeAll')}, ${title}`}
          hitSlop={14}
          onPress={() => router.push(href)}
        >
          <Text v="label" color={colors.muted}>
            {t('common.seeAll')}
          </Text>
        </Pressable>
      </Row>
      {children}
    </>
  );
}

export default function Home() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const { address, estate } = useChosenAddress();
  const shops = (key: string, query: string) =>
    [
      ['businesses', key, estate],
      () => api('GET', `/v1/catalog/businesses?${nearParam(estate)}&${query}`, businessesResponse),
    ] as const;
  const near = useRoleQuery(...shops('near', 'sort=nearest'));
  const popular = useRoleQuery(...shops('popular', 'sort=rating'));
  const offers = useRoleQuery(...shops('offers', 'offers=true'));
  const front = useCategories().data;
  const categories = front?.categories ?? CATEGORY_KEYS;
  const client = useQueryClient();
  const key = useRoleKey();
  const fetching = useIsFetching({ queryKey: key('businesses') });

  const nearIds = new Set(near.data?.businesses.slice(0, RAIL).map((b) => b.id));
  const rest = (list: typeof popular) => (list.data?.businesses ?? []).filter((b) => !nearIds.has(b.id));
  const offerRail = rest(offers).slice(0, RAIL);
  const shown = new Set(offerRail.map((b) => b.id));
  const popularRail = rest(popular)
    .filter((b) => !shown.has(b.id))
    .slice(0, RAIL);

  return (
    <Screen
      top={18}
      refresh={{
        busy: fetching > 0 && near.data !== undefined,
        go: () => void client.invalidateQueries({ queryKey: key('businesses') }),
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/customer/addresses')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
      >
        <MapPin size={22} color={colors.orange} />
        <View>
          <Text v="tiny">{t('home.deliverTo')}</Text>
          <Text v="name" style={{ fontFamily: font.heavy }}>
            {address ? `${address.label} · ${address.estate}` : estate}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="search"
        onPress={() => router.push('/customer/explore')}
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
      {front?.welcome && (
        <Card tint={colors.orange} pad={16}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text v="h2" style={{ fontSize: 20, lineHeight: 23 }}>
                {front.welcome.title}
              </Text>
              <Text v="small" color={colors.charcoal}>
                {t('home.promoBody', { code: front.welcome.code })}
              </Text>
            </View>
            <Picture
              source={CATEGORY_ART.restaurants!}
              size={84}
              contain
              style={{ backgroundColor: 'transparent' }}
            />
          </Row>
        </Card>
      )}
      {!signedIn && (
        <Card tint={colors.orangeTint}>
          <Text v="small" color={colors.charcoal}>
            {t('home.guest')}
          </Text>
          <Button small label={t('common.signIn')} onPress={signIn} />
        </Card>
      )}
      <View style={{ gap: 10 }}>
        {[0, 4].map((start) => (
          <Row key={start} gap={8} style={{ alignItems: 'stretch' }}>
            {categories.slice(start, start + 4).map((category) => (
              <Pressable
                key={category}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/customer/explore', params: { category } })}
                style={({ pressed }) => [
                  {
                    flex: 1,
                    alignItems: 'center',
                    gap: 6,
                    paddingVertical: 8,
                    paddingHorizontal: 0,
                    borderRadius: 16,
                    backgroundColor: colors.white,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Picture
                  source={CATEGORY_ART[category] ?? CATEGORY_ART.groceries}
                  size={48}
                  contain
                  style={{ backgroundColor: 'transparent' }}
                />
                <Text
                  center
                  maxFontSizeMultiplier={1.2}
                  color={colors.charcoal}
                  style={{ fontFamily: font.semibold, fontSize: 11, lineHeight: 14 }}
                >
                  {t(`category.${category}`)}
                </Text>
              </Pressable>
            ))}
          </Row>
        ))}
      </View>
      <Sponsored placement="home_banner" />
      <Sponsored placement="featured_store" />
      <Sponsored placement="featured_product" />
      <Rail title={t('home.near')} href="/customer/explore?sort=nearest">
        <Loaded
          query={near}
          bones={<Bones of="shop" count={2} />}
          isEmpty={(d) => d.businesses.length === 0}
          empty={<Notice icon={Store} title={t('home.empty', { estate })} body={t('home.emptyBody')} />}
        >
          {(d) => d.businesses.slice(0, RAIL).map((b) => <ShopCard key={b.id} business={b} />)}
        </Loaded>
      </Rail>
      {offerRail.length > 0 && (
        <Rail title={t('home.offers')} href="/customer/explore?offers=1">
          {offerRail.map((b) => (
            <ShopCard key={b.id} business={b} />
          ))}
        </Rail>
      )}
      {popularRail.length > 0 && (
        <Rail title={t('home.popular')} href="/customer/explore?sort=rating">
          {popularRail.map((b) => (
            <ShopCard key={b.id} business={b} />
          ))}
        </Rail>
      )}
    </Screen>
  );
}

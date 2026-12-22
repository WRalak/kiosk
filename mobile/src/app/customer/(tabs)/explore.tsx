import {
  businessesResponse,
  CATEGORIES,
  formatKsh,
  productsResponse,
  type CatalogQuery,
  type Category,
} from '@kiosk/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Search, ListFilter, X } from 'lucide-react-native';
import { useDeferredValue, useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { ProductPicture, ShopCard, Sponsored } from '@/components/shop';
import { Bones, Loaded, Notice } from '@/components/states';
import {
  Button,
  Chip,
  Chips,
  colors,
  font,
  IconButton,
  Row,
  Screen,
  Segments,
  Sheet,
  Text,
} from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { nearParam, useChosenAddress } from '@/lib/data';
import { useRoleKey, useRoleQuery } from '@/lib/query';

type Sort = CatalogQuery['sort'];
interface Filters {
  category: Category | null;
  open: boolean;
  offers: boolean;
  sort: Sort;
  within: number | null;
}
const NONE: Filters = { category: null, open: false, offers: false, sort: 'recommended', within: null };
const SORTS: Sort[] = ['recommended', 'nearest', 'rating', 'fastest'];
const QUICK: Category[] = ['restaurants', 'groceries', 'pharmacy'];

/** Waits for a pause in typing before searching. */
function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value.trim()), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return useDeferredValue(settled);
}

export default function Explore() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string; sort?: string; offers?: string }>();
  const { estate } = useChosenAddress();
  const [text, setText] = useState('');
  const [view, setView] = useState<'businesses' | 'products'>('businesses');
  const [filters, setFilters] = useState(NONE);
  const [sheet, setSheet] = useState(false);
  const q = useSettled(text);
  const change = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));

  // Arriving from a tile or "See all" on the home screen starts a fresh search.
  const wanted = [params.category, params.sort, params.offers].join();
  const [seen, setSeen] = useState('');
  if (wanted !== seen) {
    setSeen(wanted);
    if (wanted !== ',,') {
      setText('');
      setView('businesses');
      setFilters({
        ...NONE,
        category: CATEGORIES.find((c) => c.key === params.category)?.key ?? null,
        sort: SORTS.find((s) => s === params.sort) ?? 'recommended',
        offers: params.offers === '1',
      });
    }
  }

  const roleKey = useRoleKey();
  const query = [
    nearParam(estate),
    `sort=${filters.sort}`,
    q && `q=${encodeURIComponent(q)}`,
    filters.category && `category=${filters.category}`,
    filters.open && 'open=true',
    filters.offers && 'offers=true',
    filters.within && `within=${filters.within}`,
  ]
    .filter(Boolean)
    .join('&');
  const shops = useInfiniteQuery({
    queryKey: roleKey('businesses', 'search', query),
    queryFn: ({ pageParam }) =>
      api('GET', `/v1/catalog/businesses?${query}&page=${pageParam}`, businessesResponse),
    initialPageParam: 1,
    getNextPageParam: (last) => last.nextPage,
    enabled: view === 'businesses',
    placeholderData: keepPreviousData,
  });
  const products = useRoleQuery(
    ['products', q],
    () => api('GET', `/v1/catalog/products?q=${encodeURIComponent(q)}`, productsResponse),
    { enabled: view === 'products' && q.length >= 2 },
  );
  const none = <Notice icon={Search} title={t('explore.none')} body={t('explore.noneBody')} />;

  return (
    <Screen top={18}>
      <Row>
        <Row
          style={{
            flex: 1,
            minHeight: 52,
            paddingLeft: 14,
            borderRadius: 16,
            backgroundColor: colors.white,
            borderWidth: 2,
            borderColor: colors.charcoal,
          }}
        >
          <Search size={20} color={colors.charcoal} />
          <TextInput
            accessibilityLabel={t('explore.search')}
            placeholder={t('explore.search')}
            placeholderTextColor={colors.muted}
            value={text}
            onChangeText={setText}
            returnKeyType="search"
            maxLength={60}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 48,
              // Browsers ignore the width unless the style is set too.
              outlineStyle: 'solid',
              outlineWidth: 0,
              fontFamily: font.medium,
              fontSize: 15,
              color: colors.charcoal,
            }}
          />
          {text !== '' && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('explore.clear')}
              onPress={() => setText('')}
              style={{ padding: 14 }}
            >
              <X size={18} color={colors.muted} />
            </Pressable>
          )}
        </Row>
        <IconButton
          icon={ListFilter}
          label={t('explore.filters')}
          size={20}
          color={colors.white}
          onPress={() => setSheet(true)}
          style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.charcoal }}
        />
      </Row>
      <Chips>
        <Chip
          label={t('explore.all')}
          on={!filters.category && !filters.open && !filters.offers && !filters.within}
          onPress={() => setFilters({ ...NONE, sort: filters.sort })}
        />
        {[...new Set([...QUICK, ...(filters.category ? [filters.category] : [])])].map((c) => (
          <Chip
            key={c}
            label={t(`category.${c}`)}
            on={filters.category === c}
            onPress={() => change({ category: filters.category === c ? null : c })}
          />
        ))}
        <Chip
          label={t('explore.openNow')}
          on={filters.open}
          onPress={() => change({ open: !filters.open })}
        />
        <Chip
          label={t('explore.offers')}
          on={filters.offers}
          onPress={() => change({ offers: !filters.offers })}
        />
      </Chips>
      <Segments
        value={view}
        onChange={setView}
        options={[
          { key: 'businesses', label: t('explore.businesses') },
          { key: 'products', label: t('explore.products') },
        ]}
      />
      {view === 'businesses' ? (
        <Loaded query={shops} bones={<Bones of="shop" />} isEmpty={(d) => !d.pages[0]?.total} empty={none}>
          {(d) => {
            const total = d.pages[0]!.total;
            return (
              <>
                {filters.category && <Sponsored placement="category" category={filters.category} />}
                {q.length >= 2 && (
                  <Sponsored placement="search" {...(filters.category && { category: filters.category })} />
                )}
                <Text v="small">
                  {t(total === 1 ? 'explore.countOne' : 'explore.count', {
                    n: total,
                    sort: t(`sort.${filters.sort}`),
                  })}
                </Text>
                {d.pages
                  .flatMap((p) => p.businesses)
                  .map((b) => (
                    <ShopCard key={b.id} business={b} />
                  ))}
                {shops.hasNextPage && (
                  <Button
                    kind="outline"
                    label={t('common.seeAll')}
                    busy={shops.isFetchingNextPage}
                    onPress={() => void shops.fetchNextPage()}
                  />
                )}
              </>
            );
          }}
        </Loaded>
      ) : q.length < 2 ? (
        <Notice icon={Search} title={t('explore.typeMore')} body={t('explore.typeMoreBody')} />
      ) : (
        <Loaded
          query={products}
          bones={<Bones of="row" count={4} />}
          isEmpty={(d) => !d.products.length}
          empty={none}
        >
          {({ products: found }) => (
            <>
              <Text v="small">
                {t(found.length === 1 ? 'explore.productCountOne' : 'explore.productCount', {
                  n: found.length,
                })}
              </Text>
              {found.map((p) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: '/customer/product/[id]',
                      params: { id: p.id, shop: p.businessId },
                    })
                  }
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                    borderRadius: 18,
                    backgroundColor: colors.white,
                  }}
                >
                  <ProductPicture image={p.images[0] ?? null} size={56} />
                  <View style={{ flex: 1 }}>
                    <Text v="strong">{p.name}</Text>
                    <Text v="tiny" style={{ marginTop: 2 }}>
                      {p.businessName}
                    </Text>
                  </View>
                  <Text v="strong">{p.inStock ? formatKsh(p.price) : t('store.soldOut')}</Text>
                </Pressable>
              ))}
            </>
          )}
        </Loaded>
      )}
      <Sheet open={sheet} onClose={() => setSheet(false)} title={t('explore.filters')}>
        <Text v="label">{t('explore.sort')}</Text>
        <Chips>
          {SORTS.map((s) => (
            <Chip
              key={s}
              label={t(`sort.${s}`)}
              on={filters.sort === s}
              onPress={() => change({ sort: s })}
            />
          ))}
        </Chips>
        <Text v="label">{t('explore.distance')}</Text>
        <Chips>
          {[null, 2, 5, 10].map((km) => (
            <Chip
              key={km ?? 0}
              label={km ? `${km} km` : t('explore.any')}
              on={filters.within === km}
              onPress={() => change({ within: km })}
            />
          ))}
        </Chips>
        <Text v="label">{t('explore.category')}</Text>
        <Chips>
          <Chip label={t('explore.any')} on={!filters.category} onPress={() => change({ category: null })} />
          {CATEGORIES.map(({ key }) => (
            <Chip
              key={key}
              label={t(`category.${key}`)}
              on={filters.category === key}
              onPress={() => change({ category: key })}
            />
          ))}
        </Chips>
        <Button label={t('explore.show')} onPress={() => setSheet(false)} />
      </Sheet>
    </Screen>
  );
}

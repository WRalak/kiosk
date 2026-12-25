import type { Category } from '@kiosk/shared-types';
import { formatMoney } from '@kiosk/utilities';
import {
  businessesResponse,
  productsResponse,
  type BusinessCard,
  type CatalogQuery,
} from '@kiosk/validation';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Search, ListFilter, X } from '@kiosk/ui/icons';
import { memo, useDeferredValue, useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useMarket } from '@kiosk/api-client/market';
import { categoryName } from '@kiosk/ui/category';
import { ProductPicture } from '@kiosk/ui/product';
import { ShopCard, Sponsored } from '@/components/shop';
import { Bones, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import {
  Button,
  Chip,
  Chips,
  colors,
  font,
  IconButton,
  Row,
  ListScreen,
  Segments,
  Sheet,
  Text,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import type { CatalogProduct } from '@/lib/basket';
import { askFrom, useChosenAddress } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';

type Found = CatalogProduct;
type Sort = CatalogQuery['sort'];
interface Filters {
  category: Category | null;
  /** One of the kinds under the category. */
  kind: Category | null;
  collect: boolean;
  open: boolean;
  offers: boolean;
  sort: Sort;
  within: number | null;
}
const NONE: Filters = {
  category: null,
  kind: null,
  collect: false,
  open: false,
  offers: false,
  sort: 'recommended',
  within: null,
};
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
  const params = useLocalSearchParams<{ category?: string; sort?: string; offers?: string }>();
  const { spot } = useChosenAddress();
  const market = useMarket();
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
        category: market.categories.find((c) => c === params.category) ?? null,
        sort: SORTS.find((s) => s === params.sort) ?? 'recommended',
        offers: params.offers === '1',
      });
    }
  }

  const query = [
    `sort=${filters.sort}`,
    q && `q=${encodeURIComponent(q)}`,
    filters.category && `category=${filters.category}`,
    filters.kind && `subcategory=${filters.kind}`,
    filters.collect && 'fulfilment=pickup',
    filters.open && 'open=true',
    filters.offers && 'offers=true',
    filters.within && `within=${filters.within}`,
  ]
    .filter(Boolean)
    .join('&');
  const shops = useInfiniteQuery({
    queryKey: ['businesses', 'search', spot, query],
    queryFn: async ({ pageParam, signal }) =>
      api(
        'GET',
        `/v1/catalog/businesses?${await askFrom()}&${query}&page=${pageParam}`,
        businessesResponse,
        undefined,
        {
          signal,
        },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => last.nextPage,
    enabled: view === 'businesses',
    placeholderData: keepPreviousData,
  });
  const products = useLoad(
    ['products', q, spot],
    async ({ signal }) =>
      api(
        'GET',
        `/v1/catalog/products?${await askFrom()}&q=${encodeURIComponent(q)}`,
        productsResponse,
        undefined,
        {
          signal,
        },
      ),
    { enabled: view === 'products' && q.length >= 2 },
  );
  const none = <Notice icon={Search} title={t('explore.none')} body={t('explore.noneBody')} />;
  const byShop = view === 'businesses';
  const kinds = market.categoryList.filter((c) => c.parent && c.parent === filters.category);
  const found = rowsOf(shops, (d) => d.pages.flatMap((p) => p.businesses));
  const items = byShop || q.length < 2 ? [] : rowsOf(products, (d) => d.products);
  const total = shops.data?.pages[0]?.total ?? 0;
  const top = (
    <>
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
          on={!filters.category && !filters.open && !filters.offers && !filters.within && !filters.collect}
          onPress={() => setFilters({ ...NONE, sort: filters.sort })}
        />
        {[...new Set([...QUICK, ...(filters.category ? [filters.category] : [])])].map((c) => (
          <Chip
            key={c}
            label={categoryName(c)}
            on={filters.category === c}
            onPress={() => change({ category: filters.category === c ? null : c, kind: null })}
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
      {kinds.length > 0 && byShop && (
        <Chips>
          {kinds.map((c) => (
            <Chip
              key={c.key}
              accent="orange"
              label={categoryName(c.key)}
              on={filters.kind === c.key}
              onPress={() => change({ kind: filters.kind === c.key ? null : c.key })}
            />
          ))}
        </Chips>
      )}
      <Segments
        value={view}
        onChange={setView}
        options={[
          { key: 'businesses', label: t('explore.businesses') },
          { key: 'products', label: t('explore.products') },
        ]}
      />
      {found.length > 0 && byShop && (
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
        </>
      )}
      {items.length > 0 && (
        <Text v="small">
          {t(items.length === 1 ? 'explore.productCountOne' : 'explore.productCount', { n: items.length })}
        </Text>
      )}
    </>
  );

  return (
    <>
      {byShop ? (
        <ListScreen
          top={18}
          header={top}
          data={found}
          row={shopRow}
          empty={<NoRows query={shops} bones={<Bones of="shop" />} none={none} />}
          more={
            shops.hasNextPage
              ? { busy: shops.isFetchingNextPage, go: () => void shops.fetchNextPage() }
              : undefined
          }
        />
      ) : (
        <ListScreen
          top={18}
          header={top}
          data={items}
          row={productRow}
          empty={
            q.length < 2 ? (
              <Notice icon={Search} title={t('explore.typeMore')} body={t('explore.typeMoreBody')} />
            ) : (
              <NoRows query={products} bones={<Bones of="row" count={4} />} none={none} />
            )
          }
        />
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
        <Text v="label">{t('explore.how')}</Text>
        <Chips>
          <Chip
            label={t('checkout.delivery')}
            on={!filters.collect}
            onPress={() => change({ collect: false })}
          />
          <Chip label={t('checkout.pickup')} on={filters.collect} onPress={() => change({ collect: true })} />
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
          <Chip
            label={t('explore.any')}
            on={!filters.category}
            onPress={() => change({ category: null, kind: null })}
          />
          {market.categories.map((key) => (
            <Chip
              key={key}
              label={categoryName(key)}
              on={filters.category === key}
              onPress={() => change({ category: key, kind: null })}
            />
          ))}
        </Chips>
        <Button label={t('explore.show')} onPress={() => setSheet(false)} />
      </Sheet>
    </>
  );
}

const shopRow = (b: BusinessCard) => <ShopCard business={b} />;
const productRow = (p: Found) => <ProductRow product={p} />;

const ProductRow = memo(function ProductRow({ product: p }: { product: Found }) {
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

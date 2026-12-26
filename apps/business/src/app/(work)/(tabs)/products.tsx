import { formatMoney } from '@kiosk/utilities';
import { businessProduct, type BusinessProduct } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Boxes, Package, Plus, Tag } from '@kiosk/ui/icons';
import { memo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ProductPicture } from '@kiosk/ui/product';
import { NoAccess } from '@/components/shop-order';
import { Bones, message, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import {
  Badge,
  Button,
  Card,
  Chip,
  Chips,
  ErrorText,
  Field,
  ListScreen,
  Row,
  Screen,
  Text,
  Toggle,
} from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { ShopState } from '@/components/shop-state';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShop, useShopProducts } from '@/lib/work';

const low = (p: BusinessProduct) => p.stock <= p.lowStockAt;
const VIEWS = { all: () => true, low, hidden: (p: BusinessProduct) => !p.available };

export default function Products() {
  const router = useRouter();
  const shop = useShop();
  const allowed = useCan('products');
  const canPromote = useCan('promotions');
  const products = useShopProducts();
  const [view, setView] = useState<keyof typeof VIEWS>('all');
  const [q, setQ] = useState('');
  const flip = useAct(
    ({ id, available }: { id: string; available: boolean }) =>
      api('POST', `/v1/business/products/${id}/available`, businessProduct, { available }),
    ['products'],
  );
  const all = rowsOf(products, (d) => d.products);
  const shown = all.filter((p) => VIEWS[view](p) && p.name.toLowerCase().includes(q.trim().toLowerCase()));
  if (shop.data && !allowed)
    return (
      <Screen top={12}>
        <TabHead title={t('tab.products')}>
          <ShopState />
        </TabHead>
        <NoAccess />
      </Screen>
    );
  return (
    <ListScreen
      top={12}
      refresh={{ busy: products.isRefetching && !products.isPending, go: () => void products.refetch() }}
      footer={
        <Button
          kind="yellow"
          icon={Plus}
          label={t('products.add')}
          onPress={() => router.push('/product/new')}
        />
      }
      header={
        <>
          <TabHead title={t('tab.products')}>
            <ShopState />
          </TabHead>
          <Field label={t('products.search')} value={q} onChangeText={setQ} autoCorrect={false} />
          <Row>
            <Button
              small
              kind="quiet"
              icon={Boxes}
              style={{ flex: 1 }}
              label={t('inventory.title')}
              onPress={() => router.push('/inventory')}
            />
            {canPromote && (
              <Button
                small
                kind="quiet"
                icon={Tag}
                style={{ flex: 1 }}
                label={t('promos.title')}
                onPress={() => router.push('/promotions')}
              />
            )}
          </Row>
          <Chips>
            {(['all', 'low', 'hidden'] as const).map((key) => (
              <Chip
                key={key}
                label={`${t(`products.${key}`)} ${all.filter(VIEWS[key]).length}`}
                on={view === key}
                onPress={() => setView(key)}
              />
            ))}
          </Chips>
          {flip.error && <ErrorText>{message(flip.error)}</ErrorText>}
        </>
      }
      data={shown}
      row={(p) => {
        const on = flip.isPending && flip.variables.id === p.id ? flip.variables.available : p.available;
        return <ProductRow product={p} on={on} flip={flip.mutate} />;
      }}
      empty={
        <NoRows
          query={products}
          bones={<Bones of="row" count={5} />}
          none={
            <Notice
              icon={Package}
              title={t(all.length ? 'explore.none' : 'products.none')}
              body={t(all.length ? 'products.noMatch' : 'products.noneBody')}
            />
          }
        />
      }
    />
  );
}

const ProductRow = memo(function ProductRow({
  product: p,
  on,
  flip,
}: {
  product: BusinessProduct;
  on: boolean;
  flip: (to: { id: string; available: boolean }) => void;
}) {
  const router = useRouter();
  return (
    <Card pad={12}>
      <Row>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('products.edit')}
          onPress={() => router.push(`/product/${p.id}`)}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
        >
          <ProductPicture image={p.images[0] ?? null} name={p.name} size={52} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text v="strong">{p.name}</Text>
            <Text v="tiny">
              {[formatMoney(p.price), p.variants.length > 1 && t('products.sizes', { n: p.variants.length })]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {p.stock <= 0 ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Badge tone="red" label={t('products.out')} />
              </View>
            ) : low(p) ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Badge tone="orange" label={t('products.left', { n: p.stock })} />
              </View>
            ) : (
              <Text v="tiny">{t('products.stock', { n: p.stock })}</Text>
            )}
          </View>
        </Pressable>
        <Toggle
          on={on}
          label={t('products.onSale', { name: p.name })}
          onChange={(available) => flip({ id: p.id, available })}
        />
      </Row>
    </Card>
  );
});

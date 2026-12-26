import { STOCK_REASONS } from '@kiosk/shared-types';
import { adjustStockResponse, stockHistoryResponse, type BusinessProduct } from '@kiosk/validation';
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from '@kiosk/ui/icons';
import { Pick } from '@kiosk/ui/form';
import { ProductPicture } from '@kiosk/ui/product';
import { Bones, message, NoRows, rowsOf } from '@kiosk/ui/states';
import {
  Badge,
  Button,
  Card,
  colors,
  ErrorText,
  ListScreen,
  Row,
  Segments,
  Sheet,
  Stepper,
  Text,
} from '@kiosk/ui';
import { t, type Key } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { clock, dayName } from '@kiosk/utilities/time';
import { useAct } from '@kiosk/api-client/query';
import { useShopProducts } from '@/lib/work';

export default function Inventory() {
  const router = useRouter();
  const [tab, setTab] = useState<'levels' | 'history'>('levels');
  const products = useShopProducts();
  const history = useLoad(
    ['stock'],
    () => api('GET', '/v1/business/inventory/history', stockHistoryResponse),
    { enabled: tab === 'history' },
  );
  const [picked, setPicked] = useState<BusinessProduct | null>(null);
  const frame = {
    title: t('inventory.title'),
    header: (
      <Segments
        value={tab}
        onChange={setTab}
        options={[
          { key: 'levels', label: t('inventory.levels') },
          { key: 'history', label: t('tab.history') },
        ]}
      />
    ),
  };
  const levels = rowsOf(products, (d) =>
    [...d.products].sort((a, b) => a.stock - a.lowStockAt - (b.stock - b.lowStockAt)),
  );
  const bones = <Bones of="row" count={5} />;
  return (
    <>
      {tab === 'levels' ? (
        <ListScreen
          {...frame}
          data={levels}
          row={(p) => (
            <Card pad={12} hint={t('inventory.adjust')} onPress={() => setPicked(p)}>
              <Row>
                <ProductPicture image={p.images[0] ?? null} name={p.name} size={44} />
                <View style={{ flex: 1 }}>
                  <Text v="strong">{p.name}</Text>
                  <Text v="tiny" color={p.stock <= p.lowStockAt ? colors.orangeText : undefined}>
                    {[
                      t('products.stock', { n: p.stock }),
                      p.stock <= 0 ? t('inventory.out') : p.stock <= p.lowStockAt ? t('inventory.low') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <Badge label={t('inventory.adjust')} tone="yellow" />
                <ChevronRight size={18} color={colors.charcoal} />
              </Row>
            </Card>
          )}
          empty={<NoRows query={products} bones={bones} none={<Text>{t('products.noneBody')}</Text>} />}
        />
      ) : (
        <ListScreen
          {...frame}
          data={rowsOf(history, (d) => d.moves)}
          row={(m) => (
            <Card pad={12} onPress={m.productId ? () => router.push(`/product/${m.productId}`) : undefined}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text v="strong">{m.product}</Text>
                  <Text v="tiny">
                    {[t(`stock.${m.reason}` as Key), m.by, `${dayName(m.at)} ${clock(m.at)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text v="strong" color={m.change > 0 ? colors.greenDark : colors.redDark}>
                    {m.change > 0 ? `+${m.change}` : `−${-m.change}`}
                  </Text>
                  <Text v="tiny">{t('inventory.balance', { n: m.balance })}</Text>
                </View>
                {m.productId && <ChevronRight size={18} color={colors.charcoal} />}
              </Row>
            </Card>
          )}
          empty={<NoRows query={history} bones={bones} none={<Text>{t('inventory.noHistory')}</Text>} />}
        />
      )}
      {picked && <Adjust product={picked} onClose={() => setPicked(null)} />}
    </>
  );
}

function Adjust({ product, onClose }: { product: BusinessProduct; onClose: () => void }) {
  const [reason, setReason] = useState<(typeof STOCK_REASONS)[number]>('restock');
  const [qty, setQty] = useState(1);
  const [less, setLess] = useState(false);
  // Damaged goods leave; restocks and returns come in; an adjustment can go either way.
  const out = reason === 'damaged' || (reason === 'adjustment' && less);
  const change = out ? -qty : qty;
  const counted = product.variants.filter((v) => v.stock !== null);
  const [variant, setVariant] = useState(counted[0]?.label);
  const stock = counted.find((v) => v.label === variant)?.stock ?? product.stock;
  const after = stock + change;
  const save = useAct(
    () =>
      api('POST', `/v1/business/inventory/${product.id}/adjust`, adjustStockResponse, {
        change,
        reason,
        ...(variant && { variant }),
      }),
    ['products', 'stock', 'home'],
    onClose,
  );
  return (
    <Sheet open onClose={onClose} title={t('inventory.adjustTitle', { name: product.name })}>
      {counted.length > 0 && (
        <Pick
          label={t('inventory.which')}
          options={counted.map((v) => ({ key: v.label, label: `${v.label} (${v.stock})` }))}
          on={variant ? [variant] : []}
          onPick={setVariant}
        />
      )}
      <Pick
        options={STOCK_REASONS.map((key) => ({ key, label: t(`stock.${key}`) }))}
        on={[reason]}
        onPick={setReason}
      />
      {reason === 'adjustment' && (
        <Segments
          value={less ? 'less' : 'more'}
          onChange={(v) => setLess(v === 'less')}
          options={[
            { key: 'more', label: t('inventory.add') },
            { key: 'less', label: t('inventory.remove') },
          ]}
        />
      )}
      <Row>
        <Text v="strong" style={{ flex: 1 }}>
          {t(out ? 'inventory.remove' : 'inventory.add')}
        </Text>
        <Stepper qty={qty} min={1} type={t('inventory.howMany')} onChange={setQty} />
      </Row>
      <Row>
        {[5, 10, 50].map((n) => (
          <Button
            key={n}
            small
            kind="quiet"
            style={{ flex: 1 }}
            label={`+${n}`}
            onPress={() => setQty(Math.min(100_000, qty + n))}
          />
        ))}
      </Row>
      {save.error && <ErrorText>{message(save.error)}</ErrorText>}
      {after < 0 && <ErrorText>{t('inventory.notEnough', { n: stock })}</ErrorText>}
      <Button
        label={t('inventory.save', { change: change > 0 ? `+${change}` : `−${-change}`, after })}
        disabled={after < 0}
        busy={save.isPending}
        onPress={() => save.mutate()}
      />
    </Sheet>
  );
}

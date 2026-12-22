import {
  adjustStockResponse,
  STOCK_REASONS,
  stockHistoryResponse,
  type BusinessProduct,
} from '@kiosk/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { Pick } from '@/components/form';
import { ProductPicture } from '@/components/shop';
import { Bones, Loaded, message } from '@/components/states';
import {
  Button,
  Card,
  colors,
  ErrorText,
  Row,
  Screen,
  Segments,
  Sheet,
  Stepper,
  Text,
} from '@/components/ui';
import { t, type Key } from '@/i18n';
import { api } from '@/lib/api';
import { useRoleQuery } from '@/lib/query';
import { clock, dayName } from '@/lib/time';
import { useAct, useShopProducts } from '@/lib/work';

export default function Inventory() {
  const [tab, setTab] = useState<'levels' | 'history'>('levels');
  const products = useShopProducts();
  const history = useRoleQuery(
    ['stock'],
    () => api('GET', '/v1/business/inventory/history', stockHistoryResponse),
    { enabled: tab === 'history' },
  );
  const [picked, setPicked] = useState<BusinessProduct | null>(null);
  return (
    <Screen title={t('inventory.title')}>
      <Segments
        value={tab}
        onChange={setTab}
        options={[
          { key: 'levels', label: t('inventory.levels') },
          { key: 'history', label: t('tab.history') },
        ]}
      />
      {tab === 'levels' ? (
        <Loaded
          query={products}
          bones={<Bones of="row" count={5} />}
          isEmpty={(d) => !d.products.length}
          empty={<Text>{t('products.noneBody')}</Text>}
        >
          {(d) =>
            [...d.products]
              .sort((a, b) => a.stock - a.lowStockAt - (b.stock - b.lowStockAt))
              .map((p) => (
                <Card key={p.id} pad={12}>
                  <Row>
                    <ProductPicture image={p.images[0] ?? null} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text v="strong">{p.name}</Text>
                      <Text v="tiny" color={p.stock <= p.lowStockAt ? colors.orangeText : undefined}>
                        {[
                          t('products.stock', { n: p.stock }),
                          p.stock <= 0
                            ? t('inventory.out')
                            : p.stock <= p.lowStockAt
                              ? t('inventory.low')
                              : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Button small kind="quiet" label={t('inventory.adjust')} onPress={() => setPicked(p)} />
                  </Row>
                </Card>
              ))
          }
        </Loaded>
      ) : (
        <Loaded
          query={history}
          bones={<Bones of="row" count={5} />}
          isEmpty={(d) => !d.moves.length}
          empty={<Text>{t('inventory.noHistory')}</Text>}
        >
          {(d) =>
            d.moves.map((m) => (
              <Card key={m.id} pad={12}>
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
                    <Text v="strong" color={m.change > 0 ? colors.greenDark : colors.red}>
                      {m.change > 0 ? `+${m.change}` : `−${-m.change}`}
                    </Text>
                    <Text v="tiny">{t('inventory.balance', { n: m.balance })}</Text>
                  </View>
                </Row>
              </Card>
            ))
          }
        </Loaded>
      )}
      {picked && <Adjust product={picked} onClose={() => setPicked(null)} />}
    </Screen>
  );
}

function Adjust({ product, onClose }: { product: BusinessProduct; onClose: () => void }) {
  const [reason, setReason] = useState<(typeof STOCK_REASONS)[number]>('restock');
  const [qty, setQty] = useState(1);
  const [less, setLess] = useState(false);
  // Damaged goods leave; restocks and returns come in; an adjustment can go either way.
  const out = reason === 'damaged' || (reason === 'adjustment' && less);
  const change = out ? -qty : qty;
  const after = product.stock + change;
  const save = useAct(
    () => api('POST', `/v1/business/inventory/${product.id}/adjust`, adjustStockResponse, { change, reason }),
    ['products', 'stock', 'home'],
    onClose,
  );
  return (
    <Sheet open onClose={onClose} title={t('inventory.adjustTitle', { name: product.name })}>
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
        <Stepper qty={qty} min={1} onChange={setQty} />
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
      {after < 0 && <ErrorText>{t('inventory.notEnough', { n: product.stock })}</ErrorText>}
      <Button
        label={t('inventory.save', { change: change > 0 ? `+${change}` : `−${-change}`, after })}
        disabled={after < 0}
        busy={save.isPending}
        onPress={() => save.mutate()}
      />
    </Sheet>
  );
}

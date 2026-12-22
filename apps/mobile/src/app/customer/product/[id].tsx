import { formatKsh } from '@kiosk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Store } from 'lucide-react-native';
import { useState } from 'react';
import { ProductPicture, useAddToBasket } from '@/components/shop';
import { Bone, Loaded, Notice } from '@/components/states';
import { Button, Card, Choice, colors, Field, Row, Screen, Stepper, Text } from '@/components/ui';
import { t } from '@/i18n';
import { makeLine, unitPrice } from '@/lib/basket';
import { useProducts, useStore } from '@/lib/data';

export default function Product() {
  const { id, shop } = useLocalSearchParams<{ id: string; shop: string }>();
  const router = useRouter();
  const store = useStore(shop);
  const products = useProducts(shop);
  const product = products.data?.products.find((p) => p.id === id);
  const [chosen, setChosen] = useState<string>();
  const [addons, setAddons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const { add, dialog } = useAddToBasket(() => router.back());

  const variant = chosen ?? product?.variants[0]?.label;
  const ready = product && store.data && product.inStock && !product.prescription;
  const price = product ? unitPrice(product, variant, addons) * qty : 0;

  return (
    <Screen
      title={t('product.title')}
      footer={
        product && (
          <Row>
            <Stepper qty={qty} min={1} onChange={(n) => setQty(Math.min(99, n))} />
            <Button
              kind="orange"
              style={{ flex: 1 }}
              disabled={!ready}
              label={product.inStock ? t('product.add', { price: formatKsh(price) }) : t('store.soldOut')}
              onPress={() => {
                const s = store.data;
                if (s)
                  add(
                    { id: s.id, name: s.name, cover: s.cover },
                    makeLine(product, { variant, addons, note, qty }),
                  );
              }}
            />
          </Row>
        )
      }
    >
      <Loaded
        query={products}
        bones={
          <>
            <Bone height={176} round={22} />
            <Bone height={28} width="60%" />
            <Bone height={56} round={20} />
            <Bone height={56} round={20} />
          </>
        }
        isEmpty={() => !product}
        empty={<Notice icon={Store} title={t('product.gone')} />}
      >
        {() =>
          product && (
            <>
              <Card pad={8} style={{ alignItems: 'center', borderRadius: 22 }}>
                <ProductPicture image={product.images[0] ?? null} size={160} plain />
              </Card>
              <Text v="h1" style={{ fontSize: 24, lineHeight: 28 }}>
                {product.name}
              </Text>
              {product.description !== '' && <Text>{product.description}</Text>}
              {product.prescription && (
                <Card tint={colors.orangeTint}>
                  <Text v="small" color={colors.charcoal}>
                    {t('product.prescription')}
                  </Text>
                </Card>
              )}
              {product.ageRestricted && (
                <Card tint={colors.orangeTint}>
                  <Text v="small" color={colors.charcoal}>
                    {t('product.adult')}
                  </Text>
                </Card>
              )}
              {product.variants.length > 0 && <Text v="h3">{t('product.size')}</Text>}
              {product.variants.map((v) => (
                <Choice
                  key={v.label}
                  label={v.label}
                  detail={formatKsh(v.price)}
                  on={v.label === variant}
                  onPress={() => setChosen(v.label)}
                />
              ))}
              {product.addons.length > 0 && <Text v="h3">{t('product.extras')}</Text>}
              {product.addons.map((a) => (
                <Choice
                  key={a.label}
                  many
                  label={a.label}
                  detail={`+ ${formatKsh(a.price)}`}
                  on={addons.includes(a.label)}
                  onPress={() =>
                    setAddons((now) =>
                      now.includes(a.label) ? now.filter((l) => l !== a.label) : [...now, a.label],
                    )
                  }
                />
              ))}
              <Field
                label={t(store.data?.category === 'restaurants' ? 'product.note' : 'product.noteShop')}
                placeholder={store.data?.category === 'restaurants' ? t('product.noteHint') : undefined}
                value={note}
                onChangeText={setNote}
                maxLength={200}
              />
            </>
          )
        }
      </Loaded>
      {dialog}
    </Screen>
  );
}

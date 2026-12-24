import { formatMoney } from '@kiosk/utilities';
import { okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Store } from '@kiosk/ui/icons';
import { useState } from 'react';
import { ProductPicture } from '@kiosk/ui/product';
import { useAddToBasket } from '@/components/shop';
import { Bone, Loaded, message, Notice } from '@kiosk/ui/states';
import { Button, Card, Choice, colors, ErrorText, Field, Row, Screen, Sheet, Stepper, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { makeLine, unitPrice } from '@/lib/basket';
import { useProducts, useStore } from '@/lib/data';
import { useSession } from '@kiosk/authentication';

export default function Product() {
  const { id, shop } = useLocalSearchParams<{ id: string; shop: string }>();
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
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
              label={product.inStock ? t('product.add', { price: formatMoney(price) }) : t('store.soldOut')}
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
                  detail={formatMoney(v.price)}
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
                  detail={`+ ${formatMoney(a.price)}`}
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
              {signedIn && <Report id={product.id} />}
            </>
          )
        }
      </Loaded>
      {dialog}
    </Screen>
  );
}

const REASONS = ['wrong_price', 'wrong_photo', 'not_allowed', 'other'] as const;
function Report({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const send = useMutation({
    mutationFn: (reason: (typeof REASONS)[number]) =>
      api('POST', `/v1/catalog/products/${id}/report`, okResponse, { reason }),
    onSuccess: () => setOpen(false),
  });
  if (send.isSuccess) return <Text v="small">{t('report.sent')}</Text>;
  return (
    <>
      <Button small kind="quiet" label={t('report.open')} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('report.title')}>
        {REASONS.map((reason) => (
          <Button
            key={reason}
            small
            kind="quiet"
            label={t(`report.${reason}`)}
            busy={send.isPending && send.variables === reason}
            disabled={send.isPending}
            onPress={() => send.mutate(reason)}
          />
        ))}
        {send.error && <ErrorText>{message(send.error)}</ErrorText>}
      </Sheet>
    </>
  );
}

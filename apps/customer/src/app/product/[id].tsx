import { formatMoney } from '@kiosk/utilities';
import { okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Heart, Store } from '@kiosk/ui/icons';
import { useSignIn } from '@/components/guest';
import { Fragment, useState } from 'react';
import { Pressable } from 'react-native';
import { example, ownPhoto } from '@kiosk/ui/art';
import { ProductPicture } from '@kiosk/ui/product';
import { useAddToBasket } from '@/components/shop';
import { Bone, Loaded, message, Notice } from '@kiosk/ui/states';
import {
  Button,
  Card,
  Chip,
  Chips,
  Choice,
  colors,
  ErrorText,
  Field,
  IconButton,
  Row,
  Screen,
  Sheet,
  Stepper,
  Text,
} from '@kiosk/ui';
import { makeText, t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { makeLine, unitPrice, type CatalogProduct } from '@/lib/basket';
import { ClosedCard, stateName } from '@kiosk/ui/hours';
import { canOrder, useProducts, useSavedProducts, useSaveProduct, useStore } from '@/lib/data';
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

  const [measured, setMeasured] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState(0);

  const signIn = useSignIn(`/product/${id}?shop=${shop}`);
  const save = useSaveProduct(id);
  const kept = useSavedProducts().data?.products.some((p) => p.id === id) ?? false;
  const saved = save.isPending ? save.variables : kept;

  const variants = product?.variants ?? [];
  const variant = chosen ?? (variants.find((v) => v.inStock) ?? variants[0])?.label;
  const picked = variants.find((v) => v.label === variant);
  const inStock = product?.inStock && (picked?.inStock ?? true);
  const open = canOrder(store.data);
  const ready =
    inStock &&
    open &&
    store.data &&
    !product.prescription &&
    product.measurements.every((name) => measured[name]?.trim());
  const price = product ? unitPrice(product, variant, addons) * qty : 0;

  return (
    <Screen
      title={t('product.title')}
      action={
        product && (
          <IconButton
            icon={Heart}
            label={t(saved ? 'product.unsave' : 'product.save')}
            onPress={() => (signedIn ? save.mutate(!saved) : signIn())}
            style={saved ? { backgroundColor: colors.orange } : null}
          />
        )
      }
      footer={
        product && (
          <Row>
            <Stepper qty={qty} min={1} onChange={(n) => setQty(Math.min(99, n))} />
            <Button
              kind="orange"
              style={{ flex: 1 }}
              disabled={!ready}
              label={
                !open
                  ? stateName(store.data!.hours.status)
                  : inStock
                    ? t('product.add', { price: formatMoney(price) })
                    : t('store.soldOut')
              }
              onPress={() => {
                const s = store.data;
                if (s)
                  add(
                    { id: s.id, name: s.name, cover: s.cover },
                    makeLine(product, {
                      variant,
                      addons,
                      note,
                      qty,
                      measurements: Object.fromEntries(
                        product.measurements.map((name) => [name, measured[name]?.trim() ?? '']),
                      ),
                    }),
                  );
              }}
            />
          </Row>
        )
      }
    >
      {save.error && <ErrorText>{message(save.error)}</ErrorText>}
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
                <ProductPicture
                  image={product.images[photo] ?? null}
                  name={product.name}
                  size={product.images.length > 1 ? 260 : 160}
                  plain
                />
              </Card>
              {product.images.length > 1 && (
                <Chips>
                  {product.images.map((image, i) => (
                    <Pressable
                      key={image}
                      accessibilityRole="button"
                      accessibilityLabel={t('product.photo', { n: i + 1, of: product.images.length })}
                      accessibilityState={{ selected: i === photo }}
                      onPress={() => setPhoto(i)}
                      style={{
                        borderRadius: 14,
                        borderWidth: 2,
                        borderColor: i === photo ? colors.orange : 'transparent',
                      }}
                    >
                      <ProductPicture image={image} size={56} />
                    </Pressable>
                  ))}
                </Chips>
              )}
              {!ownPhoto(product.images) && example(product.name) && (
                <Text v="tiny" style={{ textAlign: 'center' }}>
                  {t('product.example')}
                </Text>
              )}
              <Text v="h1" style={{ fontSize: 24, lineHeight: 28 }}>
                {product.name}
              </Text>
              {store.data && !store.data.openNow && (
                <ClosedCard of={store.data.hours} more={t(open ? 'store.canSchedule' : 'store.canBrowse')} />
              )}
              {product.description !== '' && <Text>{product.description}</Text>}
              {product.fabric && <Text>{t('product.fabric', { fabric: product.fabric })}</Text>}
              {product.makeDays && <Text v="strong">{makeText(product.makeDays)}</Text>}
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
              <Variants of={product.variants} picked={picked} onPick={setChosen} />
              {product.measurements.length > 0 && (
                <>
                  <Text v="h3">{t('product.measure')}</Text>
                  <Text v="small">{t('product.measureBody')}</Text>
                  {product.measurements.map((name) => (
                    <Field
                      key={name}
                      label={name}
                      value={measured[name] ?? ''}
                      onChangeText={(value) => setMeasured((now) => ({ ...now, [name]: value }))}
                      maxLength={30}
                    />
                  ))}
                </>
              )}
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
              {(product.finalSale || store.data?.returnsPolicy) && (
                <Card>
                  <Text v="label">{t('product.returns')}</Text>
                  {product.finalSale && <Text v="small">{t('product.finalSale')}</Text>}
                  {store.data?.returnsPolicy && <Text v="small">{store.data.returnsPolicy}</Text>}
                </Card>
              )}
              {signedIn && <Report id={product.id} />}
            </>
          )
        }
      </Loaded>
      {dialog}
    </Screen>
  );
}

type Variant = CatalogProduct['variants'][number];
/** Sizes and colours as two short rows when the shop gave both, and otherwise a list. */
function Variants({
  of: all,
  picked,
  onPick,
}: {
  of: Variant[];
  picked: Variant | undefined;
  onPick: (label: string) => void;
}) {
  if (!all.length) return null;
  const parts = (['size', 'colour'] as const).filter((part) => all.every((v) => v[part]));
  // Two that differ in neither can only be told apart by their full names.
  const apart = new Set(all.map((v) => `${v.size}|${v.colour}`)).size === all.length;
  if (!parts.length || !apart)
    return (
      <>
        <Text v="h3">{t('product.size')}</Text>
        {all.map((v) => (
          <Choice
            key={v.label}
            label={v.label}
            detail={v.inStock ? formatMoney(v.price) : t('store.soldOut')}
            on={v === picked}
            onPress={() => onPick(v.label)}
          />
        ))}
      </>
    );
  return parts.map((part) => {
    const other = part === 'size' ? 'colour' : 'size';
    return (
      <Fragment key={part}>
        <Text v="h3">{t(`product.${part}`)}</Text>
        <Chips>
          {[...new Set(all.map((v) => v[part]!))].map((value) => {
            const having = all.filter((v) => v[part] === value);
            // Keeps the other choice if this one comes in it.
            const next = having.find((v) => v[other] === picked?.[other]) ?? having[0]!;
            return (
              <Chip
                key={value}
                accent="orange"
                label={next.inStock ? value : `${value} · ${t('store.soldOut')}`}
                on={picked?.[part] === value}
                onPress={() => onPick(next.label)}
              />
            );
          })}
        </Chips>
      </Fragment>
    );
  });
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

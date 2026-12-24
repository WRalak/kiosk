import { businessProduct, okResponse, productBody, type BusinessProduct } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, Plus, Trash2 } from '@kiosk/ui/icons';
import { here } from '@kiosk/shared-types';
import { moneyText, parseMoney } from '@kiosk/utilities';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { fieldError, problems } from '@kiosk/api-client/check';
import { ProductPicture } from '@kiosk/ui/product';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import { useUnsaved } from '@/components/unsaved';
import {
  Button,
  Card,
  Choice,
  colors,
  Confirm,
  ErrorText,
  Field,
  IconButton,
  Row,
  Screen,
  Text,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useDraft } from '@kiosk/utilities/draft';
import { choosePhoto, takePhoto, upload, type Picked } from '@kiosk/ui/files';
import { useAct } from '@kiosk/api-client/query';
import { useShopProducts } from '@/lib/work';

export default function ProductPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const products = useShopProducts();
  if (id === 'new') return <Editor />;
  return (
    <Loaded
      query={products}
      bones={
        <Screen title={t('products.edit')}>
          <Bones of="row" count={5} />
        </Screen>
      }
      isEmpty={(d) => !d.products.some((p) => p.id === id)}
      empty={
        <Screen title={t('products.edit')}>
          <Notice icon={Trash2} title={t('product.gone')} />
        </Screen>
      }
    >
      {(d) => <Editor product={d.products.find((p) => p.id === id)} />}
    </Loaded>
  );
}

interface Option {
  label: string;
  price: string;
}
const toOptions = (list: { label: string; price: number }[] = []): Option[] =>
  list.map((o) => ({ label: o.label, price: moneyText(o.price) }));
const cash = (text: string) => parseMoney(text) ?? Number.NaN;
const number = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);
const fromOptions = (list: Option[]) =>
  list.filter((o) => o.label.trim() || o.price).map((o) => ({ label: o.label, price: cash(o.price) }));

const startOf = (p: BusinessProduct | undefined) => ({
  form: {
    name: p?.name ?? '',
    description: p?.description ?? '',
    section: p?.section ?? '',
    price: p ? moneyText(p.price) : '',
    wasPrice: p?.wasPrice ? moneyText(p.wasPrice) : '',
    lowStockAt: String(p?.lowStockAt ?? 5),
    stock: '0',
    prescription: p?.prescription ?? false,
    ageRestricted: p?.ageRestricted ?? false,
  },
  variants: toOptions(p?.variants),
  addons: toOptions(p?.addons),
});

function Editor({ product: p }: { product?: BusinessProduct | undefined }) {
  const router = useRouter();
  const [start] = useState(() => startOf(p));
  const [form, setForm] = useState(start.form);
  const [variants, setVariants] = useState(start.variants);
  const [addons, setAddons] = useState(start.addons);
  const [photo, setPhoto] = useState<{ uri: string; key: string } | null>(null);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const now = { form, variants, addons };
  const dirty = photo !== null || JSON.stringify(now) !== JSON.stringify(start);
  const draft = useDraft(`product.${p?.id ?? 'new'}`, now, dirty);
  const { dialog, leave } = useUnsaved(dirty, draft.forget);
  const [restored, setRestored] = useState(false);
  const show = (d: typeof start) => {
    setForm(d.form);
    setVariants(d.variants);
    setAddons(d.addons);
  };
  // Found once, when the page opens and before anything has been typed.
  if (draft.saved && !restored) {
    setRestored(true);
    show({ ...draft.saved, form: { ...start.form, ...draft.saved.form } });
  }
  const finish = () => {
    draft.forget();
    leave(() => router.back());
  };
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const body = {
    name: form.name,
    description: form.description,
    section: form.section,
    price: cash(form.price),
    wasPrice: form.wasPrice.trim() ? cash(form.wasPrice) : null,
    variants: fromOptions(variants),
    addons: fromOptions(addons),
    lowStockAt: number(form.lowStockAt),
    image: photo?.key ?? null,
    prescription: form.prescription,
    ageRestricted: form.ageRestricted,
    ...(!p && { stock: number(form.stock) }),
  };
  const bad = problems(productBody, body);
  const pick = useMutation({
    mutationFn: async (from: () => Promise<Picked | null>) => {
      const file = await from();
      return file && { uri: file.uri, key: await upload('product', file) };
    },
    onSuccess: (done) => done && setPhoto(done),
  });
  const save = useAct(
    () => api(p ? 'PUT' : 'POST', `/v1/business/products${p ? `/${p.id}` : ''}`, businessProduct, body),
    ['products', 'home'],
    finish,
  );
  const remove = useAct(
    () => api('DELETE', `/v1/business/products/${p!.id}`, okResponse),
    ['products', 'home'],
    finish,
  );
  const error = (field: 'name' | 'section' | 'price' | 'wasPrice' | 'stock' | 'lowStockAt') =>
    (tried && bad[field] ? t(`products.bad.${field}`) : undefined) ?? fieldError(save.error, field);
  const field = (
    key: 'name' | 'section' | 'price' | 'wasPrice' | 'stock' | 'lowStockAt',
    props: Partial<Parameters<typeof Field>[0]> = {},
  ) => (
    <Field
      label={t(key === 'stock' ? 'products.stockNow' : `products.${key}`, {
        currency: here().currency.label,
      })}
      value={form[key]}
      onChangeText={(v) => put({ [key]: v })}
      error={error(key)}
      {...props}
    />
  );
  const digits = { keyboardType: 'number-pad', maxLength: 7 } as const;
  return (
    <Screen
      title={t(p ? 'products.edit' : 'products.add')}
      footer={
        <>
          {save.error && <ErrorText>{message(save.error)}</ErrorText>}
          {tried && Object.keys(bad).length > 0 && <ErrorText>{t('products.check')}</ErrorText>}
          <Button
            label={t(p ? 'common.save' : 'products.add')}
            busy={save.isPending}
            disabled={pick.isPending}
            onPress={() => (Object.keys(bad).length ? setTried(true) : save.mutate())}
          />
        </>
      }
    >
      {dialog}
      {restored && dirty && (
        <Card tint={colors.yellowTint}>
          <Text color={colors.charcoal}>{t('unsaved.restored')}</Text>
          <Button small kind="quiet" label={t('unsaved.discard')} onPress={() => show(start)} />
        </Card>
      )}
      <Card>
        <View style={{ alignItems: 'center' }}>
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel={t('products.photo')}
              style={{ width: 120, height: 120, borderRadius: 14 }}
            />
          ) : (
            <ProductPicture image={p?.images[0] ?? null} size={120} />
          )}
        </View>
        <Row>
          <Button
            small
            kind="quiet"
            icon={Camera}
            style={{ flex: 1 }}
            label={t('doc.take')}
            busy={pick.isPending && pick.variables === takePhoto}
            disabled={pick.isPending}
            onPress={() => pick.mutate(takePhoto)}
          />
          <Button
            small
            kind="quiet"
            style={{ flex: 1 }}
            label={t('products.gallery')}
            busy={pick.isPending && pick.variables === choosePhoto}
            disabled={pick.isPending}
            onPress={() => pick.mutate(choosePhoto)}
          />
        </Row>
        {pick.error && <ErrorText>{message(pick.error)}</ErrorText>}
      </Card>
      {field('name', { maxLength: 80 })}
      <Field
        label={t('products.description')}
        value={form.description}
        onChangeText={(description) => put({ description })}
        multiline
        maxLength={500}
        style={{ paddingVertical: 14 }}
      />
      {field('section', { maxLength: 40, placeholder: t('products.sectionHint') })}
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>{field('price', digits)}</View>
        <View style={{ flex: 1 }}>{field('wasPrice', { ...digits, placeholder: t('common.optional') })}</View>
      </Row>
      <Options
        title={t('products.sizesTitle')}
        note={t('products.sizesNote')}
        name={t('product.size')}
        list={variants}
        onChange={setVariants}
        error={tried ? bad.variants : undefined}
      />
      <Options
        title={t('product.extras')}
        note={t('products.extrasNote')}
        name={t('products.extra')}
        list={addons}
        onChange={setAddons}
        error={tried ? bad.addons : undefined}
      />
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          {p ? (
            <Field
              label={t('products.stockNow')}
              value={String(p.stock)}
              editable={false}
              note={t('products.stockNote')}
            />
          ) : (
            field('stock', digits)
          )}
        </View>
        <View style={{ flex: 1 }}>{field('lowStockAt', digits)}</View>
      </Row>
      <Choice
        many
        label={t('products.age')}
        on={form.ageRestricted}
        onPress={() => put({ ageRestricted: !form.ageRestricted })}
      />
      <Choice
        many
        label={t('products.prescription')}
        note={t('products.prescriptionNote')}
        on={form.prescription}
        onPress={() => put({ prescription: !form.prescription })}
      />
      {p && (
        <Button kind="outline" icon={Trash2} label={t('products.delete')} onPress={() => setAsking(true)} />
      )}
      <Confirm
        open={asking}
        title={t('address.deleteTitle', { label: p?.name ?? '' })}
        body={remove.error ? message(remove.error) : t('products.deleteBody')}
        yes={t('products.delete')}
        busy={remove.isPending}
        onYes={() => remove.mutate()}
        onClose={() => setAsking(false)}
      />
    </Screen>
  );
}

function Options({
  title,
  note,
  name,
  list,
  onChange,
  error,
}: {
  title: string;
  note: string;
  name: string;
  list: Option[];
  onChange: (list: Option[]) => void;
  error?: string | undefined;
}) {
  const set = (i: number, patch: Partial<Option>) =>
    onChange(list.map((o, at) => (at === i ? { ...o, ...patch } : o)));
  return (
    <Card>
      <Text v="h3">{title}</Text>
      <Text v="tiny">{note}</Text>
      {list.map((o, i) => (
        <Row key={i} style={{ alignItems: 'flex-end' }}>
          <View style={{ flex: 1.7 }}>
            <Field
              label={`${name} ${i + 1}`}
              value={o.label}
              onChangeText={(label) => set(i, { label })}
              maxLength={60}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label={here().currency.label}
              accessibilityLabel={`${name} ${i + 1}, ${here().currency.label}`}
              value={o.price}
              onChangeText={(price) => set(i, { price })}
              keyboardType="number-pad"
              maxLength={7}
            />
          </View>
          <IconButton
            icon={Trash2}
            size={18}
            label={t('products.removeOption', { name: o.label || `${name} ${i + 1}` })}
            onPress={() => onChange(list.filter((_, at) => at !== i))}
            style={{ marginBottom: 4 }}
          />
        </Row>
      ))}
      {error && <ErrorText>{t('products.bad.options')}</ErrorText>}
      <Button
        small
        kind="quiet"
        icon={Plus}
        label={t('common.add')}
        onPress={() => onChange([...list, { label: '', price: '' }])}
      />
    </Card>
  );
}

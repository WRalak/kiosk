import { businessProduct, okResponse, productBody, type BusinessProduct } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, Plus, Trash2 } from '@kiosk/ui/icons';
import { here } from '@kiosk/shared-types';
import { moneyText, parseMoney } from '@kiosk/utilities';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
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
  Divider,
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
interface Size {
  size: string;
  colour: string;
  price: string;
  stock: string;
}
/** A photo that is already there is known by its address, and a new one by the key it was sent under. */
interface Photo {
  key: string;
  uri?: string;
}
const labelOf = (v: Size) => [v.size.trim(), v.colour.trim()].filter(Boolean).join(' · ');
const toOptions = (list: { label: string; price: number }[] = []): Option[] =>
  list.map((o) => ({ label: o.label, price: moneyText(o.price) }));
const MOST_PHOTOS = 6;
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
    fabric: p?.fabric ?? '',
    makeDays: p?.makeDays ? String(p.makeDays) : '',
    measurements: p?.measurements.join(', ') ?? '',
    finalSale: p?.finalSale ?? false,
    countEach: p?.variants.some((v) => v.stock !== null) ?? false,
  },
  variants: (p?.variants ?? []).map((v): Size => ({
    size: v.size ?? (v.colour ? '' : v.label),
    colour: v.colour ?? '',
    price: moneyText(v.price),
    stock: String(v.stock ?? 0),
  })),
  addons: toOptions(p?.addons),
});

function Editor({ product: p }: { product?: BusinessProduct | undefined }) {
  const router = useRouter();
  const [start] = useState(() => startOf(p));
  const [form, setForm] = useState(start.form);
  const [variants, setVariants] = useState(start.variants);
  const [addons, setAddons] = useState(start.addons);
  const [had] = useState<Photo[]>(() => p?.images.map((key) => ({ key })) ?? []);
  const [photos, setPhotos] = useState(had);
  const [sending, setSending] = useState(false);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const now = { form, variants, addons };
  const dirty =
    JSON.stringify(photos) !== JSON.stringify(had) || JSON.stringify(now) !== JSON.stringify(start);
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
    show({
      ...draft.saved,
      form: { ...start.form, ...draft.saved.form },
      // Drafts kept by an older version of the app had one name for each size.
      variants: draft.saved.variants.every((v) => typeof v.size === 'string')
        ? draft.saved.variants
        : start.variants,
    });
  }
  const finish = () => {
    draft.forget();
    leave(() => router.back());
  };
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  /** Once sizes are counted apart they stay that way: one count can't be shared out again. */
  const counted = p?.variants.some((v) => v.stock !== null) ?? false;
  const each = form.countEach && variants.length > 0;
  const body = {
    name: form.name,
    description: form.description,
    section: form.section,
    price: cash(form.price),
    wasPrice: form.wasPrice.trim() ? cash(form.wasPrice) : null,
    variants: variants
      .filter((v) => v.size.trim() || v.colour.trim() || v.price)
      .map((v) => ({
        label: labelOf(v),
        price: cash(v.price),
        // A long name from before sizes and colours were apart stays a name.
        size: v.size.trim().length <= 30 ? v.size.trim() || null : null,
        colour: v.colour.trim() || null,
        stock: each ? number(v.stock) : null,
      })),
    addons: fromOptions(addons),
    lowStockAt: number(form.lowStockAt),
    images: photos.map((photo) => photo.key),
    fabric: form.fabric.trim() || null,
    makeDays: form.makeDays.trim() ? number(form.makeDays) : null,
    measurements: form.measurements
      .split(/[,;\n]/)
      .map((m) => m.trim())
      .filter(Boolean),
    finalSale: form.finalSale,
    prescription: form.prescription,
    ageRestricted: form.ageRestricted,
    ...(!p && !each && { stock: number(form.stock) }),
  };
  const bad = problems(productBody, body);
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
            disabled={sending}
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
      <Photos name={form.name} list={photos} onChange={setPhotos} onBusy={setSending} />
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
      {p && (
        <Button
          small
          kind="quiet"
          label={t('prices.title')}
          onPress={() => router.push({ pathname: '/prices/[id]', params: { id: p.id } })}
        />
      )}
      <Sizes
        list={variants}
        onChange={setVariants}
        each={form.countEach}
        fixed={counted}
        had={p?.variants.map((v) => v.label) ?? []}
        onEach={() => put({ countEach: !form.countEach })}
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
          ) : each ? (
            <Text v="small">{t('products.stockEach')}</Text>
          ) : (
            field('stock', digits)
          )}
        </View>
        <View style={{ flex: 1 }}>{field('lowStockAt', digits)}</View>
      </Row>
      <Card>
        <Text v="h3">{t('products.madeTitle')}</Text>
        <Text v="tiny">{t('products.madeNote')}</Text>
        <Field
          label={t('products.fabric')}
          value={form.fabric}
          onChangeText={(fabric) => put({ fabric })}
          maxLength={60}
          placeholder={t('products.fabricHint')}
        />
        <Field
          label={t('products.makeDays')}
          note={t('products.makeDaysNote')}
          value={form.makeDays}
          onChangeText={(makeDays) => put({ makeDays })}
          keyboardType="number-pad"
          maxLength={3}
          placeholder={t('common.optional')}
          error={tried && bad.makeDays ? t('products.bad.makeDays') : undefined}
        />
        <Field
          label={t('products.measurements')}
          note={t('products.measurementsNote')}
          value={form.measurements}
          onChangeText={(measurements) => put({ measurements })}
          maxLength={400}
          placeholder={t('products.measurementsHint')}
          error={tried && bad.measurements ? t('products.bad.measurements') : undefined}
        />
        <Choice
          many
          label={t('products.finalSale')}
          on={form.finalSale}
          onPress={() => put({ finalSale: !form.finalSale })}
        />
      </Card>
      <Choice
        many
        label={t('products.age')}
        note={p?.ageRestricted ? t('products.ageSet') : undefined}
        on={form.ageRestricted}
        onPress={() => !p?.ageRestricted && put({ ageRestricted: !form.ageRestricted })}
      />
      {(p?.restricted || form.ageRestricted) && (
        <Card tint={colors.orangeTint}>
          <Text v="small" color={colors.charcoal}>
            {t('products.restricted')}
          </Text>
          <Button small kind="quiet" label={t('licence.title')} onPress={() => router.push('/licences')} />
        </Card>
      )}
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

function Photos({
  name,
  list,
  onChange,
  onBusy,
}: {
  name: string;
  list: Photo[];
  onChange: (list: Photo[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const pick = useMutation({
    mutationFn: async (from: () => Promise<Picked | null>) => {
      onBusy(true);
      const file = await from();
      return file && { uri: file.uri, key: await upload('product', file) };
    },
    onSuccess: (done) => done && onChange([...list, done]),
    onSettled: () => onBusy(false),
  });
  const full = list.length >= MOST_PHOTOS;
  return (
    <Card>
      <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
        {list.length === 0 && <ProductPicture image={null} size={120} />}
        {list.map((photo, i) => (
          <View key={photo.key} style={{ alignItems: 'center', gap: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(i ? 'products.photoFirst' : 'products.photoMain', { n: i + 1 })}
              onPress={() => onChange([photo, ...list.filter((other) => other !== photo)])}
              style={{
                borderRadius: 16,
                borderWidth: 2,
                borderColor: i ? 'transparent' : colors.orange,
              }}
            >
              {photo.uri ? (
                <Image source={{ uri: photo.uri }} style={{ width: 88, height: 88, borderRadius: 14 }} />
              ) : (
                <ProductPicture image={photo.key} name={name} size={88} />
              )}
            </Pressable>
            <IconButton
              icon={Trash2}
              size={18}
              label={t('products.removeOption', { name: t('product.photo', { n: i + 1, of: list.length }) })}
              onPress={() => onChange(list.filter((other) => other !== photo))}
            />
          </View>
        ))}
      </Row>
      {list.length > 1 && <Text v="tiny">{t('products.photoNote')}</Text>}
      {!full && (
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
      )}
      {pick.error && <ErrorText>{message(pick.error)}</ErrorText>}
    </Card>
  );
}

function Sizes({
  list,
  onChange,
  each,
  fixed,
  had,
  onEach,
  error,
}: {
  list: Size[];
  onChange: (list: Size[]) => void;
  each: boolean;
  fixed: boolean;
  had: string[];
  onEach: () => void;
  error?: string | undefined;
}) {
  const set = (i: number, patch: Partial<Size>) =>
    onChange(list.map((v, at) => (at === i ? { ...v, ...patch } : v)));
  const box = (i: number, key: keyof Size, label: string, props: Partial<Parameters<typeof Field>[0]>) => (
    <View style={{ flex: 1 }}>
      <Field
        label={label}
        accessibilityLabel={`${label}, ${i + 1}`}
        value={list[i]![key]}
        onChangeText={(text) => set(i, { [key]: text })}
        {...props}
      />
    </View>
  );
  const digits = { keyboardType: 'number-pad', maxLength: 7 } as const;
  return (
    <Card>
      <Text v="h3">{t('products.sizesTitle')}</Text>
      <Text v="tiny">{t('products.sizesNote')}</Text>
      {list.map((v, i) => {
        // Its count changes in Inventory, where each change has a reason.
        const known = fixed && had.includes(labelOf(v));
        return (
          <View key={i} style={{ gap: 8 }}>
            {i > 0 && <Divider />}
            <Row style={{ alignItems: 'flex-end' }}>
              {box(i, 'size', t('product.size'), { maxLength: 30 })}
              {box(i, 'colour', t('product.colour'), { maxLength: 27 })}
              <IconButton
                icon={Trash2}
                size={18}
                label={t('products.removeOption', { name: labelOf(v) || `${t('product.size')} ${i + 1}` })}
                onPress={() => onChange(list.filter((_, at) => at !== i))}
                style={{ marginBottom: 4 }}
              />
            </Row>
            <Row style={{ alignItems: 'flex-start' }}>
              {box(i, 'price', here().currency.label, digits)}
              {each &&
                box(i, 'stock', t('products.stockNow'), {
                  ...digits,
                  editable: !known,
                  note: known ? t('products.stockNote') : undefined,
                })}
            </Row>
          </View>
        );
      })}
      {error && <ErrorText>{t('products.bad.options')}</ErrorText>}
      {list.length > 0 && (
        <Choice many label={t('products.countEach')} on={each} onPress={() => !fixed && onEach()} />
      )}
      <Button
        small
        kind="quiet"
        icon={Plus}
        label={t('common.add')}
        onPress={() =>
          onChange([...list, { size: '', colour: '', price: list.at(-1)?.price ?? '', stock: '0' }])
        }
      />
    </Card>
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

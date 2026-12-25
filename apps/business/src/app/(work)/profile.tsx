import { DELIVERY_MODES, here } from '@kiosk/shared-types';
import { formatPhone, moneyText, parseMoney } from '@kiosk/utilities';
import { businessResponse, updateBusinessBody } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ImageIcon } from '@kiosk/ui/icons';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { useMarket } from '@kiosk/api-client/market';
import { categoryName } from '@kiosk/ui/category';
import { Pick, toggle } from '@kiosk/ui/form';
import { EstatePick } from '@kiosk/ui/place';
import { fieldError, problems } from '@kiosk/api-client/check';
import { Cover } from '@kiosk/ui/product';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { useUnsaved } from '@/components/unsaved';
import { Button, Card, Chip, Chips, ErrorText, Field, Line, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { choosePhoto, upload } from '@kiosk/ui/files';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShop } from '@/lib/work';

type Shop = z.output<typeof businessResponse>;

export default function Profile() {
  const shop = useShop();
  return (
    <Loaded
      query={shop}
      bones={
        <Screen title={t('shop.profile')}>
          <Bones of="row" count={5} />
        </Screen>
      }
    >
      {(s) => <Editor shop={s} />}
    </Loaded>
  );
}

function Editor({ shop }: { shop: Shop }) {
  const router = useRouter();
  const client = useQueryClient();
  const key = ['shop'];
  const may = useCan('profile');
  const [start] = useState({
    phone: shop.phone ? formatPhone(shop.phone) : '',
    landmark: shop.landmark,
    opensAt: shop.opensAt,
    closesAt: shop.closesAt,
    minOrder: moneyText(shop.minOrder),
    deliveryModes: shop.deliveryModes,
    subcategories: shop.subcategories,
    radiusKm: shop.radiusKm ? String(shop.radiusKm) : '',
    areas: shop.areas,
    from: shop.deliveryHours?.from ?? '',
    to: shop.deliveryHours?.to ?? '',
    returnsPolicy: shop.returnsPolicy ?? '',
  });
  const [form, setForm] = useState(start);
  const { dialog, leave } = useUnsaved(JSON.stringify(form) !== JSON.stringify(start));
  const [tried, setTried] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { phone, from, to, ...rest } = form;
  const body = {
    ...rest,
    minOrder: parseMoney(form.minOrder) ?? Number.NaN,
    radiusKm: form.radiusKm.trim() ? Number(form.radiusKm.replace(',', '.')) : null,
    deliveryHours: from.trim() || to.trim() ? { from, to } : null,
    returnsPolicy: form.returnsPolicy.trim() || null,
    ...(phone && { phone }),
  };
  const { categoryList } = useMarket();
  const kinds = categoryList.filter((c) => c.parent === shop.category);
  const delivers = form.deliveryModes.some((m) => m !== 'pickup');
  const bad = problems(updateBusinessBody, body);
  const save = useAct(
    () => api('PATCH', '/v1/business/me', businessResponse, body),
    ['shop'],
    (next) => {
      client.setQueryData(key, next);
      leave(() => router.back());
    },
  );
  const cover = useMutation({
    mutationFn: async () => {
      const file = await choosePhoto();
      if (!file) return null;
      return api('PATCH', '/v1/business/me', businessResponse, { cover: await upload('product', file) });
    },
    onSuccess: (next) => next && client.setQueryData(key, next),
  });
  const field = (
    name: 'phone' | 'landmark' | 'opensAt' | 'closesAt' | 'minOrder',
    props: Partial<Parameters<typeof Field>[0]> = {},
  ) => (
    <Field
      label={t(`profileShop.${name}`, { currency: here().currency.label })}
      value={form[name]}
      onChangeText={(v) => put({ [name]: v })}
      editable={may}
      error={(tried && bad[name] ? t(`apply.bad.${name}`) : undefined) ?? fieldError(save.error, name)}
      {...props}
    />
  );
  return (
    <Screen
      title={t('shop.profile')}
      footer={
        may && (
          <>
            {save.error && <ErrorText>{message(save.error)}</ErrorText>}
            <Button
              label={t('common.save')}
              busy={save.isPending}
              onPress={() => (Object.keys(bad).length ? setTried(true) : save.mutate())}
            />
          </>
        )
      }
    >
      {dialog}
      <Cover business={shop} height={140} />
      {may && (
        <Button
          small
          kind="quiet"
          icon={ImageIcon}
          label={t('profileShop.cover')}
          busy={cover.isPending}
          onPress={() => cover.mutate()}
        />
      )}
      {cover.error && <ErrorText>{message(cover.error)}</ErrorText>}
      <Text v="h2">{shop.name}</Text>
      {field('phone', { keyboardType: 'phone-pad', maxLength: 17, note: t('apply.phoneNote') })}
      {field('landmark', { maxLength: 160 })}
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>{field('opensAt', { maxLength: 5 })}</View>
        <View style={{ flex: 1 }}>{field('closesAt', { maxLength: 5 })}</View>
      </Row>
      {field('minOrder', { keyboardType: 'decimal-pad', maxLength: 10 })}
      <Pick
        label={t('apply.modes')}
        options={DELIVERY_MODES.map((k) => ({ key: k, label: t(`mode.${k}`) }))}
        on={form.deliveryModes}
        onPick={(k) => may && put({ deliveryModes: toggle(form.deliveryModes, k) })}
        error={tried && bad.deliveryModes ? t('apply.bad.deliveryModes') : undefined}
      />
      {delivers && (
        <Card>
          <Text v="h3">{t('profileShop.where')}</Text>
          <Field
            label={t('profileShop.radiusKm')}
            note={t('profileShop.radiusNote')}
            value={form.radiusKm}
            onChangeText={(radiusKm) => put({ radiusKm })}
            editable={may}
            keyboardType="decimal-pad"
            maxLength={5}
            placeholder={t('common.optional')}
            error={tried && bad.radiusKm ? t('profileShop.badRadius') : undefined}
          />
          <Text v="label">{t('profileShop.areas')}</Text>
          <Text v="small">{t(form.areas.length ? 'profileShop.areasSome' : 'profileShop.areasAll')}</Text>
          {form.areas.length > 0 && (
            <Chips>
              {form.areas.map((area) => (
                <Chip
                  key={area}
                  on
                  label={area}
                  onPress={() => may && put({ areas: toggle(form.areas, area) })}
                />
              ))}
            </Chips>
          )}
          {may && (
            <Button
              small
              kind="quiet"
              label={t(choosing ? 'common.close' : 'profileShop.addArea')}
              onPress={() => setChoosing(!choosing)}
            />
          )}
          {choosing && (
            <EstatePick
              accent="dark"
              value={undefined}
              onPick={(area) => !form.areas.includes(area) && put({ areas: [...form.areas, area] })}
            />
          )}
          <Text v="label">{t('profileShop.when')}</Text>
          <Text v="small">{t('profileShop.whenNote')}</Text>
          <Row style={{ alignItems: 'flex-start' }}>
            {(['from', 'to'] as const).map((k) => (
              <View key={k} style={{ flex: 1 }}>
                <Field
                  label={t(`profileShop.${k}`)}
                  value={form[k]}
                  onChangeText={(v) => put({ [k]: v })}
                  editable={may}
                  placeholder={k === 'from' ? form.opensAt : form.closesAt}
                  maxLength={5}
                />
              </View>
            ))}
          </Row>
          {tried && bad.deliveryHours && <ErrorText>{t('apply.bad.closesAt')}</ErrorText>}
        </Card>
      )}
      {kinds.length > 0 && (
        <Pick
          label={t('apply.kinds')}
          options={kinds.map(({ key: k }) => ({ key: k, label: categoryName(k) }))}
          on={form.subcategories}
          onPick={(k) => may && put({ subcategories: toggle(form.subcategories, k) })}
        />
      )}
      <Field
        label={t('profileShop.returns')}
        note={t('profileShop.returnsNote')}
        value={form.returnsPolicy}
        onChangeText={(returnsPolicy) => put({ returnsPolicy })}
        editable={may}
        multiline
        maxLength={500}
        style={{ paddingVertical: 14 }}
      />
      <Card>
        <Line label={t('profileShop.category')} value={categoryName(shop.category)} />
        <Line label={t('address.estate')} value={shop.estate} />
        <Line label={t('profileShop.till')} value={shop.till} />
        <Text v="tiny">{t('profileShop.tillNote')}</Text>
        <Button small kind="quiet" label={t('support.write')} onPress={() => router.push('/support')} />
      </Card>
    </Screen>
  );
}

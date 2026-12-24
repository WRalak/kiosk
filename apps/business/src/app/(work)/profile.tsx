import { DELIVERY_MODES, here } from '@kiosk/shared-types';
import { formatPhone, moneyText, parseMoney } from '@kiosk/utilities';
import { businessResponse, updateBusinessBody } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ImageIcon } from '@kiosk/ui/icons';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { Pick } from '@kiosk/ui/form';
import { fieldError, problems } from '@kiosk/api-client/check';
import { Cover } from '@kiosk/ui/product';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { useUnsaved } from '@/components/unsaved';
import { Button, Card, ErrorText, Field, Line, Row, Screen, Text } from '@kiosk/ui';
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
  });
  const [form, setForm] = useState(start);
  const { dialog, leave } = useUnsaved(JSON.stringify(form) !== JSON.stringify(start));
  const [tried, setTried] = useState(false);
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { phone, ...rest } = form;
  const body = { ...rest, minOrder: parseMoney(form.minOrder) ?? Number.NaN, ...(phone && { phone }) };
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
        onPick={(k) =>
          may &&
          put({
            deliveryModes: form.deliveryModes.includes(k)
              ? form.deliveryModes.filter((m) => m !== k)
              : [...form.deliveryModes, k],
          })
        }
        error={tried && bad.deliveryModes ? t('apply.bad.deliveryModes') : undefined}
      />
      <Card>
        <Line label={t('profileShop.category')} value={t(`category.${shop.category}`)} />
        <Line label={t('address.estate')} value={shop.estate} />
        <Line label={t('profileShop.till')} value={shop.till} />
        <Text v="tiny">{t('profileShop.tillNote')}</Text>
        <Button small kind="quiet" label={t('support.write')} onPress={() => router.push('/support')} />
      </Card>
    </Screen>
  );
}

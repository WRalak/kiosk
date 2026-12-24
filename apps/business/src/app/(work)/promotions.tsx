import { here } from '@kiosk/shared-types';
import { formatMoney, parseMoney } from '@kiosk/utilities';
import { businessPromotions, promotionBody, type businessPromotion } from '@kiosk/validation';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { Pick } from '@kiosk/ui/form';
import { fieldError, problems } from '@kiosk/api-client/check';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { Badge, Button, Card, Choice, colors, ErrorText, Field, Row, Screen, Text, Toggle } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { dayName } from '@kiosk/utilities/time';
import { useAct } from '@kiosk/api-client/query';
import { useShopProducts } from '@/lib/work';

const PATH = '/v1/business/promotions';
const TYPES = ['percent', 'fixed', 'bogo', 'deal'] as const;
type Promo = z.output<typeof businessPromotion>;
const about = (p: Promo) =>
  p.type === 'percent'
    ? t('promos.percentOff', { n: p.value })
    : p.type === 'fixed'
      ? t('promos.fixedOff', { amount: formatMoney(p.value) })
      : p.type === 'deal'
        ? t('promos.dealFor', { amount: formatMoney(p.value) })
        : t('promos.bogo');

export default function Promotions() {
  const promos = useLoad(['promotions'], () => api('GET', PATH, businessPromotions));
  const products = useShopProducts();
  const [type, setType] = useState<(typeof TYPES)[number]>('percent');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [days, setDays] = useState('7');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const body = {
    name,
    type,
    productIds,
    days: Number(days || Number.NaN),
    ...(type !== 'bogo' && {
      value: type === 'percent' ? Number(value || Number.NaN) : (parseMoney(value) ?? Number.NaN),
    }),
  };
  const bad = problems(promotionBody, body);
  const start = useAct(
    () => api('POST', PATH, businessPromotions, body),
    ['promotions', 'home'],
    () => {
      setName('');
      setValue('');
      setProductIds([]);
      setTried(false);
    },
  );
  const flip = useAct(
    ({ id, active }: { id: string; active: boolean }) =>
      api('POST', `${PATH}/${id}/active`, businessPromotions, { active }),
    ['promotions'],
  );
  const [now] = useState(Date.now);
  const show = (field: 'name' | 'value' | 'days' | 'productIds') =>
    (tried && bad[field] ? t(`promos.bad.${field}`) : undefined) ?? fieldError(start.error, field);
  return (
    <Screen
      title={t('promos.title')}
      footer={
        <>
          {start.error && <ErrorText>{message(start.error)}</ErrorText>}
          <Button
            label={t('promos.start')}
            busy={start.isPending}
            onPress={() => (Object.keys(bad).length ? setTried(true) : start.mutate())}
          />
        </>
      }
    >
      {flip.error && <ErrorText>{message(flip.error)}</ErrorText>}
      <Loaded query={promos} bones={<Bones of="row" count={2} />}>
        {(d) =>
          d.promotions.map((p) => {
            const over = Date.parse(p.endsAt) < now;
            return (
              <Card key={p.id}>
                <Row>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text v="strong">{p.name}</Text>
                    <Text v="tiny">
                      {`${about(p)} · ${t(over ? 'promos.ended' : 'promos.until', { day: dayName(p.endsAt) })}`}
                    </Text>
                    <View style={{ flexDirection: 'row' }}>
                      <Badge tone="navy" label={t('promos.used', { n: p.redemptions })} />
                    </View>
                  </View>
                  {!over && (
                    <Toggle
                      on={p.active}
                      label={p.name}
                      disabled={flip.isPending}
                      onChange={(active) => flip.mutate({ id: p.id, active })}
                    />
                  )}
                </Row>
              </Card>
            );
          })
        }
      </Loaded>
      <Card>
        <Text v="h3">{t('promos.new')}</Text>
        <Field
          label={t('promos.name')}
          value={name}
          onChangeText={setName}
          maxLength={60}
          placeholder={t('promos.nameHint')}
          error={show('name')}
        />
        <Pick
          options={TYPES.map((key) => ({ key, label: t(`promos.type.${key}`) }))}
          on={[type]}
          onPick={setType}
        />
        <Row style={{ alignItems: 'flex-start' }}>
          {type !== 'bogo' && (
            <View style={{ flex: 1 }}>
              <Field
                label={t(`promos.value.${type}`, { currency: here().currency.label })}
                value={value}
                onChangeText={setValue}
                keyboardType="number-pad"
                maxLength={7}
                error={show('value')}
              />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Field
              label={t('promos.days')}
              value={days}
              onChangeText={setDays}
              keyboardType="number-pad"
              maxLength={3}
              error={show('days')}
            />
          </View>
        </Row>
        <Text v="label">{t('promos.products')}</Text>
        {show('productIds') && <ErrorText>{show('productIds')}</ErrorText>}
        <Text v="tiny" color={colors.charcoal}>
          {t('promos.youPay')}
        </Text>
      </Card>
      <Loaded query={products} bones={<Bones of="row" />}>
        {(d) =>
          d.products.map((p) => (
            <Choice
              key={p.id}
              many
              tint={colors.yellow}
              label={p.name}
              detail={formatMoney(p.price)}
              on={productIds.includes(p.id)}
              onPress={() =>
                setProductIds((ids) => (ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id]))
              }
            />
          ))
        }
      </Loaded>
    </Screen>
  );
}

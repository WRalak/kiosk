import { formatMoney } from '@kiosk/utilities';
import { AD_PLACEMENTS, growResponse, type AdPlacement } from '@kiosk/validation';
import { useState } from 'react';
import { View } from 'react-native';
import { Pick } from '@kiosk/ui/form';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import {
  Badge,
  Button,
  Card,
  colors,
  Confirm,
  ErrorText,
  Field,
  Line,
  Row,
  Screen,
  Text,
  Tip,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { dayName } from '@kiosk/utilities/time';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShopProducts } from '@/lib/work';

/** Advertising and plans. Both say plainly that they aren't open until KIOSK switches them on. */
export default function Grow() {
  const grow = useLoad(['grow'], () => api('GET', '/v1/business/grow', growResponse));
  const owner = useCan('staff');
  const products = useShopProducts().data?.products ?? [];
  const [placement, setPlacement] = useState<AdPlacement>('featured_store');
  const [title, setTitle] = useState('');
  const [days, setDays] = useState('7');
  const [productId, setProductId] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const ask = useAct(
    () =>
      api('POST', '/v1/business/campaigns', growResponse, {
        placement,
        title: title.trim(),
        days: Number(days),
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        ...(placement === 'featured_product' && productId && { productId }),
      }),
    ['grow'],
    () => setTitle(''),
  );
  const stop = useAct(
    (id: string) => api('POST', `/v1/business/campaigns/${id}/stop`, growResponse),
    ['grow', 'finance'],
    () => setStopping(null),
  );
  const plan = useAct(
    (key: string) => api('POST', '/v1/business/plan', growResponse, { plan: key }),
    ['grow', 'finance'],
  );
  return (
    <Screen title={t('grow.title')}>
      <Loaded query={grow} bones={<Bones of="row" count={4} />}>
        {({ ads, subscriptions: s }) => {
          const count = Number(days);
          const ready =
            title.trim().length >= 3 &&
            count >= 1 &&
            count <= 90 &&
            (placement !== 'featured_product' || productId);
          return (
            <>
              <Text v="h3">{t('grow.plans')}</Text>
              {!s.on && <Tip tint={colors.yellowTint}>{t('grow.plansOff')}</Tip>}
              {s.plans.map((p) => (
                <Card key={p.key} border={p.key === s.current ? colors.yellow : 'transparent'}>
                  <Row>
                    <Text v="name" style={{ flex: 1 }}>
                      {p.name}
                    </Text>
                    <Text v="strong">
                      {p.price === null
                        ? t('grow.agreed')
                        : p.price
                          ? t('grow.perMonth', { amount: formatMoney(p.price) })
                          : t('store.free')}
                    </Text>
                  </Row>
                  {p.benefits.map((b) => (
                    <Text key={b} v="small">{`•  ${b}`}</Text>
                  ))}
                  {p.key === s.current ? (
                    <Text v="small" bold color={colors.charcoal}>
                      {s.renewsAt ? t('grow.renews', { day: dayName(s.renewsAt) }) : t('grow.current')}
                    </Text>
                  ) : (
                    s.on &&
                    owner &&
                    p.price !== null && (
                      <Button
                        small
                        kind="quiet"
                        label={t('grow.choose', { plan: p.name })}
                        busy={plan.isPending && plan.variables === p.key}
                        onPress={() => plan.mutate(p.key)}
                      />
                    )
                  )}
                </Card>
              ))}
              {plan.error && <ErrorText>{message(plan.error)}</ErrorText>}
              <Text v="h3">{t('grow.ads')}</Text>
              {!ads.on && <Tip tint={colors.yellowTint}>{t('grow.adsOff')}</Tip>}
              {ads.campaigns.map((c) => (
                <Card key={c.id}>
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Text v="strong">{c.title}</Text>
                      <Text v="tiny">
                        {`${t(`ad.${c.placement}`)} · ${dayName(c.startsAt)} – ${dayName(c.endsAt)}`}
                      </Text>
                    </View>
                    <Badge
                      label={t(`ad.status.${c.status}`)}
                      tone={c.status === 'approved' ? 'green' : c.status === 'review' ? 'orange' : 'sand'}
                    />
                  </Row>
                  <Line label={t('grow.budget')} value={formatMoney(c.budget)} />
                  <Line label={t('grow.seen')} value={String(c.impressions)} />
                  <Line label={t('grow.tapped')} value={String(c.clicks)} />
                  {c.note && <Text v="small">{c.note}</Text>}
                  {(c.status === 'review' ||
                    (c.status === 'approved' && Date.parse(c.endsAt) > Date.now())) && (
                    <Button small kind="quiet" label={t('grow.stop')} onPress={() => setStopping(c.id)} />
                  )}
                </Card>
              ))}
              {ads.on && (
                <Card>
                  <Text v="h3">{t('grow.new')}</Text>
                  <Pick
                    options={AD_PLACEMENTS.map((key) => ({ key, label: t(`ad.${key}`) }))}
                    on={[placement]}
                    onPick={setPlacement}
                  />
                  <Field label={t('grow.adTitle')} value={title} onChangeText={setTitle} maxLength={60} />
                  {placement === 'featured_product' && (
                    <Pick
                      label={t('grow.product')}
                      options={products.map((p) => ({ key: p.id, label: p.name }))}
                      on={productId ? [productId] : []}
                      onPick={setProductId}
                    />
                  )}
                  <Field
                    label={t('promos.days')}
                    value={days}
                    onChangeText={setDays}
                    keyboardType="number-pad"
                    maxLength={2}
                  />
                  <Line
                    total
                    label={t('grow.cost', { amount: formatMoney(ads.perDay[placement]) })}
                    value={formatMoney(ads.perDay[placement] * (count || 0))}
                  />
                  <Text v="tiny">{t('grow.costNote')}</Text>
                  {ask.error && <ErrorText>{message(ask.error)}</ErrorText>}
                  <Button
                    kind="yellow"
                    label={t('grow.ask')}
                    disabled={!ready}
                    busy={ask.isPending}
                    onPress={() => ask.mutate()}
                  />
                </Card>
              )}
              <Confirm
                open={stopping !== null}
                title={t('grow.stopTitle')}
                body={stop.error ? message(stop.error) : t('grow.stopBody')}
                yes={t('grow.stop')}
                busy={stop.isPending}
                onYes={() => stopping && stop.mutate(stopping)}
                onClose={() => setStopping(null)}
              />
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

import { api } from '@kiosk/api-client';
import { useAct, useLoad } from '@kiosk/api-client/query';
import { COUNTER_METHODS, here, type CounterMethod } from '@kiosk/shared-types';
import {
  Button,
  Card,
  Chip,
  Chips,
  colors,
  Confirm,
  Divider,
  ErrorText,
  Field,
  IconButton,
  Line,
  Row,
  Screen,
  Sheet,
  Stepper,
  Text,
} from '@kiosk/ui';
import { ChevronLeft, ChevronRight, MessageCircle, Plus, Undo2 } from '@kiosk/ui/icons';
import { Pick } from '@kiosk/ui/form';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { formatMoney, localTime, parseMoney } from '@kiosk/utilities';
import { clock, dayName } from '@kiosk/utilities/time';
import { daySummary, type DaySummary } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { useShop, useShopProducts } from '@/lib/work';

const dayAt = (back: number) =>
  localTime(Date.now() - back * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The shop's day in one place: what sold here, what sold on KIOSK, and what should be in the drawer. */
export default function Day() {
  const client = useQueryClient();
  const shop = useShop().data;
  const [back, setBack] = useState(0);
  const [selling, setSelling] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const day = dayAt(back);
  const summary = useLoad(['day', day], () => api('GET', `/v1/business/day?day=${day}`, daySummary));
  const undo = useAct(
    (id: string) => api('POST', `/v1/business/counter-sales/${id}/void`, daySummary),
    ['products', 'home'],
    (next) => {
      client.setQueryData(['day', day], next);
      setUndoing(null);
    },
  );
  const share = (d: DaySummary) =>
    void shareOnWhatsApp(
      [
        `${shop?.name ?? 'KIOSK'} · ${dayName(`${d.day}T09:00:00Z`)}`,
        `${t('day.total')}: ${formatMoney(d.total)}`,
        `${t('day.online', { n: d.online.orders })}: ${formatMoney(d.online.total)}`,
        `${t('day.counter', { n: d.counter.sales })}: ${formatMoney(d.counter.total)}`,
        `${t('day.drawer')}: ${formatMoney(d.cashExpected)}`,
        ...(d.lowStock.length ? [`${t('day.low')}: ${d.lowStock.map((p) => p.name).join(', ')}`] : []),
      ].join('\n'),
    );
  return (
    <Screen
      title={t('day.title')}
      footer={
        back === 0 && (
          <Button kind="yellow" icon={Plus} label={t('day.add')} onPress={() => setSelling(true)} />
        )
      }
    >
      <Row>
        <IconButton icon={ChevronLeft} label={t('day.before')} onPress={() => setBack(back + 1)} />
        <Text v="h3" center style={{ flex: 1 }}>
          {back === 0 ? t('period.today') : dayName(`${day}T09:00:00Z`)}
        </Text>
        {back > 0 ? (
          <IconButton icon={ChevronRight} label={t('day.after')} onPress={() => setBack(back - 1)} />
        ) : (
          <View style={{ width: 44 }} />
        )}
      </Row>
      <Loaded query={summary} bones={<Bones of="row" count={4} />}>
        {(d) => (
          <>
            <Card tint={colors.charcoal}>
              <Text v="small" color={colors.white}>
                {t('day.total')}
              </Text>
              <Text v="display" color={colors.yellow}>
                {formatMoney(d.total)}
              </Text>
            </Card>
            <Card>
              <Line label={t('day.online', { n: d.online.orders })} value={formatMoney(d.online.total)} />
              <Line label={t('day.counter', { n: d.counter.sales })} value={formatMoney(d.counter.total)} />
              {d.counter.cash > 0 && <Line label={t('sell.cash')} value={formatMoney(d.counter.cash)} />}
              {d.counter.mobileMoney > 0 && (
                <Line label={t('sell.mobile_money')} value={formatMoney(d.counter.mobileMoney)} />
              )}
              {d.counter.credit > 0 && (
                <Line label={t('sell.credit')} value={formatMoney(d.counter.credit)} />
              )}
              <Divider />
              <Line total label={t('day.drawer')} value={formatMoney(d.cashExpected)} />
              <Text v="small">{t('day.drawerNote')}</Text>
            </Card>
            <Button
              kind="outline"
              icon={MessageCircle}
              label={t('share.whatsapp')}
              onPress={() => share(d)}
            />
            {d.best.length > 0 && (
              <Card>
                <Text v="h3">{t('day.best')}</Text>
                {d.best.map((p) => (
                  <Line key={p.name} label={`${p.qty} × ${p.name}`} value={formatMoney(p.total)} />
                ))}
              </Card>
            )}
            {d.lowStock.length > 0 && (
              <Card tint={colors.orangeTint}>
                <Text v="h3">{t('day.low')}</Text>
                {d.lowStock.map((p) => (
                  <Line key={p.name} label={p.name} value={String(p.stock)} />
                ))}
              </Card>
            )}
            {d.sales.length > 0 && <Text v="h3">{t('day.list')}</Text>}
            {d.sales.map((s) => (
              <Card key={s.id} pad={12} style={s.voided ? { opacity: 0.6 } : null}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Text v="strong" style={s.voided ? { textDecorationLine: 'line-through' } : null}>
                      {s.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}
                    </Text>
                    <Text v="tiny">
                      {[
                        clock(s.at),
                        t(`sell.${s.method}`),
                        s.reference,
                        s.note,
                        s.by,
                        s.voided && t('day.taken'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <Text v="strong">{formatMoney(s.total)}</Text>
                  {!s.voided && back === 0 && (
                    <IconButton
                      icon={Undo2}
                      size={18}
                      label={t('day.undo')}
                      onPress={() => setUndoing(s.id)}
                    />
                  )}
                </Row>
              </Card>
            ))}
          </>
        )}
      </Loaded>
      <Confirm
        open={undoing !== null}
        title={t('day.undoTitle')}
        body={undo.error ? message(undo.error) : t('day.undoBody')}
        yes={t('day.undo')}
        busy={undo.isPending}
        onYes={() => undoing && undo.mutate(undoing)}
        onClose={() => setUndoing(null)}
      />
      {selling && (
        <Sale
          onClose={() => setSelling(false)}
          onSold={(next) => {
            client.setQueryData(['day', day], next);
            setSelling(false);
          }}
        />
      )}
    </Screen>
  );
}

const pickKey = (id: string, variant?: string) => `${id}|${variant ?? ''}`;

function Sale({ onClose, onSold }: { onClose: () => void; onSold: (day: DaySummary) => void }) {
  const products = useShopProducts().data?.products ?? [];
  // Made once for this sale, so pressing again on a slow connection can't write it down twice.
  const [clientKey] = useState(() => Crypto.randomUUID());
  const [search, setSearch] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [other, setOther] = useState('');
  const [method, setMethod] = useState<CounterMethod>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const all: { key: string; id: string; variant?: string; name: string; price: number }[] = products.flatMap(
    (p) =>
      p.variants.length
        ? p.variants.map((v) => ({
            key: pickKey(p.id, v.label),
            id: p.id,
            variant: v.label,
            name: `${p.name}, ${v.label}`,
            price: v.price,
          }))
        : [{ key: pickKey(p.id), id: p.id, name: p.name, price: p.price }],
  );
  const words = search.trim().toLowerCase();
  const picked = all.filter((p) => qty[p.key]);
  const offered = all.filter((p) => !qty[p.key] && p.name.toLowerCase().includes(words)).slice(0, 8);
  const extra = other.trim() ? parseMoney(other) : 0;
  const total = picked.reduce((n, p) => n + p.price * qty[p.key]!, extra ?? 0);
  const change = (key: string, n: number) => setQty((q) => ({ ...q, [key]: n }));

  const sell = useAct(
    () =>
      api('POST', '/v1/business/counter-sales', daySummary, {
        clientKey,
        items: picked.map((p) => ({
          productId: p.id,
          qty: qty[p.key]!,
          ...(p.variant && { variant: p.variant }),
        })),
        other: extra ?? 0,
        method,
        ...(method === 'mobile_money' && reference.trim() && { reference: reference.trim() }),
        ...(note.trim() && { note: note.trim() }),
      }),
    ['products', 'home'],
    onSold,
  );
  return (
    <Sheet open onClose={onClose} title={t('day.add')}>
      {picked.map((p) => (
        <Row key={p.key}>
          <View style={{ flex: 1 }}>
            <Text v="strong">{p.name}</Text>
            <Text v="tiny">{formatMoney(p.price * qty[p.key]!)}</Text>
          </View>
          <Stepper small qty={qty[p.key]!} onChange={(n) => change(p.key, n)} />
        </Row>
      ))}
      <Field label={t('sell.find')} value={search} onChangeText={setSearch} autoCorrect={false} />
      <Chips>
        {offered.map((p) => (
          <Chip
            key={p.key}
            label={`${p.name} · ${formatMoney(p.price)}`}
            onPress={() => {
              change(p.key, 1);
              setSearch('');
            }}
          />
        ))}
      </Chips>
      <Field
        label={t('sell.other', { currency: here().currency.label })}
        value={other}
        onChangeText={setOther}
        keyboardType="decimal-pad"
        maxLength={10}
        error={extra === null ? t('sell.badAmount') : undefined}
      />
      <Pick
        label={t('sell.how')}
        options={COUNTER_METHODS.map((key) => ({ key, label: t(`sell.${key}`) }))}
        on={[method]}
        onPick={setMethod}
      />
      {method === 'mobile_money' && (
        <Field
          label={t('sell.code')}
          note={t('sell.codeNote')}
          value={reference}
          onChangeText={setReference}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={30}
        />
      )}
      {method === 'credit' && (
        <Field label={t('sell.who')} value={note} onChangeText={setNote} maxLength={120} />
      )}
      {sell.error && <ErrorText>{message(sell.error)}</ErrorText>}
      <Button
        kind="yellow"
        label={t('sell.save', { total: formatMoney(total) })}
        disabled={total <= 0 || extra === null || (method === 'credit' && !note.trim())}
        busy={sell.isPending}
        onPress={() => sell.mutate()}
      />
    </Sheet>
  );
}

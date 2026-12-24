import { formatKsh, formatPhone } from '@kiosk/utilities';
import { customerOrder, normalisePhone, paymentStatusResponse } from '@kiosk/validation';
import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { MapPin, Store } from '@/components/icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Totals, useQuote } from '@/components/quote';
import { message } from '@/components/states';
import {
  Button,
  Card,
  Chip,
  Chips,
  Choice,
  colors,
  ErrorText,
  Field,
  Row,
  Screen,
  Segments,
  Text,
} from '@/components/ui';
import { t } from '@/i18n';
import { api, ApiError, OfflineError } from '@/lib/api';
import { toItems } from '@/lib/basket';
import { useChosenAddress, useStore } from '@/lib/data';
import { useRoleKey } from '@/lib/query';
import { clock, dayName, slotDays, slots } from '@/lib/time';
import { useBasket } from '@/stores/basket';
import { useSession } from '@/stores/session';

export default function Checkout() {
  const router = useRouter();
  const client = useQueryClient();
  const roleKey = useRoleKey();
  const basket = useBasket();
  const { me, signedIn } = useSession();
  const { address } = useChosenAddress();
  const store = useStore(basket.shop?.id).data;

  const modes = store?.deliveryModes ?? [];
  const canDeliver = modes.some((m) => m !== 'pickup');
  const canCollect = modes.includes('pickup');
  const { choices, choose } = basket;
  const picked = choices.fulfilment ?? 'delivery';
  const fulfilment = store && !canDeliver ? 'pickup' : picked;
  const [useCredit, setUseCredit] = useState(true);
  const quote = useQuote(fulfilment, address?.id, useCredit);

  const closed = store?.openNow === false;
  const [now] = useState(() => Date.now());
  const later = choices.later ?? false;
  const scheduled = later || closed;
  const [day, setDay] = useState<number | null>(null);
  const slot = choices.slot ?? null;
  const days = store ? slotDays(store.opensAt, store.closesAt) : [];
  const kept = slot === null ? undefined : days.find((d) => dayName(now + d * 86_400_000) === dayName(slot));
  const chosenDay = day ?? kept ?? days[0] ?? 0;
  const times = store && scheduled ? slots(chosenDay, store.opensAt, store.closesAt) : [];
  const time = times.find((d) => d.getTime() === slot) ?? times[0];

  const chosen = choices.method ?? 'mpesa';
  const cashAllowed = quote.data?.cashAllowed ?? true;
  const method = cashAllowed ? chosen : 'mpesa';
  const [phone, setPhone] = useState(me ? formatPhone(me.phone) : '');
  const [editPhone, setEditPhone] = useState(false);
  const payer = normalisePhone(phone);
  const adult = basket.lines.some((l) => l.ageRestricted);
  const [isAdult, setIsAdult] = useState(false);

  const place = useMutation({
    mutationFn: async () => {
      const order = await api('POST', '/v1/customer/orders', customerOrder, {
        clientKey: basket.checkoutKey(),
        businessId: basket.shop!.id,
        items: toItems(basket),
        fulfilment,
        ...(fulfilment === 'delivery' && address && { addressId: address.id }),
        ...(basket.code && { code: basket.code }),
        ...(basket.instructions.trim() && { instructions: basket.instructions.trim() }),
        ...(scheduled && time && { scheduledFor: time.toISOString() }),
        useCredit,
        paymentMethod: method,
        confirmAdult: isAdult,
        expectedTotal: quote.data!.total,
      });
      // The order exists now. If the prompt fails to send, the payment screen offers another.
      if (order.paymentMethod === 'mpesa' && order.paymentStatus === 'unpaid')
        await api('POST', '/v1/payments/mpesa/stk', paymentStatusResponse, {
          orderId: order.id,
          phone: payer,
        }).catch(() => {});
      return order;
    },
    onSuccess: (order) => {
      void client.invalidateQueries({ queryKey: roleKey('orders') });
      router.dismissTo('/customer/home');
      if (order.paymentMethod === 'mpesa')
        router.push({ pathname: '/customer/pay/[id]', params: { id: order.id, phone: payer ?? '' } });
      else router.push({ pathname: '/customer/track/[id]', params: { id: order.id } });
      basket.clear();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'PRICE_CHANGED') void quote.refetch();
    },
  });

  if (!signedIn || (!basket.shop && !place.isPending && !place.isSuccess))
    return <Redirect href="/customer/basket" />;

  const total = quote.data ? formatKsh(quote.data.total) : '…';
  const pickup = fulfilment === 'pickup';
  const ready =
    quote.data &&
    !quote.isFetching &&
    !quote.isPlaceholderData &&
    !quote.isError &&
    (pickup || address) &&
    (!scheduled || time) &&
    (method === 'cash' || payer) &&
    (!adult || isAdult);

  return (
    <Screen
      title={t('checkout.title')}
      footer={
        <>
          {place.error && !place.isPending && (
            <ErrorText>
              {place.error instanceof OfflineError && onlineManager.isOnline()
                ? t('checkout.unsure')
                : message(place.error)}
            </ErrorText>
          )}
          <Button
            kind="orange"
            label={t('checkout.place', { total })}
            busy={place.isPending}
            disabled={!ready}
            onPress={() => place.mutate()}
          />
        </>
      }
    >
      <Text v="h3">{t('checkout.when')}</Text>
      {closed && <Text v="small">{t('checkout.closed', { shop: basket.shop?.name ?? '' })}</Text>}
      <Chips>
        {!closed && (
          <Chip
            accent="orange"
            label={t('checkout.asap')}
            on={!scheduled}
            onPress={() => choose({ later: false })}
          />
        )}
        <Chip
          accent="orange"
          label={t('checkout.schedule')}
          on={scheduled}
          onPress={() => choose({ later: true })}
        />
      </Chips>
      {scheduled && (
        <Card>
          <Chips>
            {days.map((d) => (
              <Chip
                key={d}
                label={dayName(now + d * 86_400_000)}
                on={d === chosenDay}
                onPress={() => {
                  setDay(d);
                  choose({ slot: null });
                }}
              />
            ))}
          </Chips>
          <Chips>
            {times.map((d) => (
              <Chip
                key={d.getTime()}
                accent="orange"
                label={clock(d)}
                on={d.getTime() === time?.getTime()}
                onPress={() => choose({ slot: d.getTime() })}
              />
            ))}
          </Chips>
        </Card>
      )}
      {canDeliver && canCollect && (
        <Segments
          value={fulfilment}
          onChange={(fulfilment) => choose({ fulfilment })}
          options={[
            { key: 'delivery', label: t('checkout.delivery') },
            { key: 'pickup', label: t('checkout.pickup') },
          ]}
        />
      )}
      <Text v="h3">{t(pickup ? 'checkout.collectFrom' : 'checkout.deliverTo')}</Text>
      {pickup ? (
        <Card>
          <Row>
            <Store size={22} color={colors.orange} />
            <View style={{ flex: 1 }}>
              <Text v="strong">{store?.name}</Text>
              <Text v="small">{store && `${store.estate} · ${store.landmark}`}</Text>
            </View>
          </Row>
        </Card>
      ) : address ? (
        <Card>
          <Row>
            <MapPin size={22} color={colors.orange} />
            <View style={{ flex: 1 }}>
              <Text v="strong">{`${address.label} · ${address.estate}`}</Text>
              <Text v="small">{`${address.building} · ${address.landmark}`}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={14}
              onPress={() => router.push('/customer/addresses')}
            >
              <Text v="small" bold color={colors.charcoal}>
                {t('common.change')}
              </Text>
            </Pressable>
          </Row>
        </Card>
      ) : (
        <Button
          kind="outline"
          icon={MapPin}
          label={t('checkout.addAddress')}
          onPress={() => router.push('/customer/address/new')}
        />
      )}
      <Text v="h3">{t('checkout.payWith')}</Text>
      <Choice
        tint={colors.green}
        label={t('checkout.mpesa')}
        note={t('checkout.mpesaNote', { phone: payer ? formatPhone(payer) : phone })}
        on={method === 'mpesa'}
        onPress={() => choose({ method: 'mpesa' })}
      >
        {method === 'mpesa' &&
          (editPhone ? (
            <Field
              label={t('checkout.mpesaPhone')}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={17}
              error={payer ? undefined : t('phone.invalid')}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('common.change')}, ${t('checkout.mpesaPhone')}`}
              hitSlop={12}
              onPress={() => setEditPhone(true)}
              style={{ marginLeft: 32, alignSelf: 'flex-start' }}
            >
              <Text v="small" bold color={colors.charcoal}>
                {t('common.change')}
              </Text>
            </Pressable>
          ))}
      </Choice>
      {cashAllowed ? (
        <Choice
          tint={colors.green}
          label={t(pickup ? 'checkout.cashPickup' : 'checkout.cash')}
          note={t(pickup ? 'checkout.cashPickupNote' : 'checkout.cashNote', { total })}
          on={method === 'cash'}
          onPress={() => choose({ method: 'cash' })}
        />
      ) : (
        <Text v="small">{t('checkout.noCash')}</Text>
      )}
      {(quote.data?.creditAvailable ?? 0) > 0 && (
        <Choice
          many
          tint={colors.orange}
          label={t('checkout.credit', { amount: formatKsh(quote.data!.creditAvailable) })}
          on={useCredit}
          onPress={() => setUseCredit(!useCredit)}
        />
      )}
      {adult && (
        <Choice
          many
          label={t('checkout.adult')}
          note={t('product.adult')}
          on={isAdult}
          onPress={() => setIsAdult(!isAdult)}
        />
      )}
      {quote.error && <ErrorText>{message(quote.error)}</ErrorText>}
      {quote.data && <Totals quote={quote.data} />}
    </Screen>
  );
}

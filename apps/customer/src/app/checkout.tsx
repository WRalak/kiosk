import { formatMoney, formatPhone } from '@kiosk/utilities';
import { customerOrder, normalisePhone, paymentStatusResponse } from '@kiosk/validation';
import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { MapPin, Store } from '@kiosk/ui/icons';
import { here, PROMPT_METHODS } from '@kiosk/shared-types';
import { useMarket } from '@kiosk/api-client/market';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CodeSheet } from '@/components/code';
import { BasketLines } from '@/components/lines';
import { Totals, useQuote } from '@/components/quote';
import { message } from '@kiosk/ui/states';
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
} from '@kiosk/ui';
import { makeText, t } from '@/i18n';
import { api, ApiError, OfflineError } from '@kiosk/api-client';
import { itemsTotal, toItems } from '@/lib/basket';
import { ClosedCard } from '@kiosk/ui/hours';
import { addressLine, canOrder, useChosenAddress, useRecipients, useStore } from '@/lib/data';
import { slotsIn } from '@kiosk/utilities/time';
import { usePlace } from '@/stores/place';
import { useBasket } from '@/stores/basket';
import { useSession } from '@kiosk/authentication';

/** What the server says when a shop can't take the order any more. */
const CLOSED = ['CLOSED', 'PAUSED', 'NO_SCHEDULING', 'NOT_TRADING', 'NO_DELIVERY_NOW', 'NOT_FOUND'];

export default function Checkout() {
  const router = useRouter();
  const client = useQueryClient();
  const basket = useBasket();
  const { me, signedIn } = useSession();
  const { address, recipient } = useChosenAddress();
  const { toMe, sendTo } = usePlace();
  const people = useRecipients().data;
  const shop = useStore(basket.shop?.id, { fresh: true });
  const store = shop.data;

  const modes = store?.deliveryModes ?? [];
  const canDeliver = modes.some((m) => m !== 'pickup');
  const canCollect = modes.includes('pickup');
  const { choices, choose } = basket;
  const picked = choices.fulfilment ?? 'delivery';
  const fulfilment = store && !canDeliver ? 'pickup' : picked;
  const [useCredit, setUseCredit] = useState(true);
  const pickup = fulfilment === 'pickup';
  /** Chosen, but not who yet. */
  const [choosing, setChoosing] = useState(false);
  const other = !pickup && (choosing || Boolean(recipient));
  const [gift, setGift] = useState(false);
  const [note, setNote] = useState('');
  const [showSender, setShowSender] = useState(true);
  const [asking, setAsking] = useState(false);
  const quote = useQuote(fulfilment, { addressId: address?.id, recipientId: recipient?.id, gift }, useCredit);

  const closed = store?.openNow === false;
  const canLater = store?.hours.takesScheduled ?? false;
  /** Nothing can be ordered: not now, and not for later. */
  const shut = !canOrder(store);
  const later = canLater && (choices.later ?? false);
  const scheduled = later || (closed && canLater);
  const [day, setDay] = useState<string | null>(null);
  const slots = store && scheduled ? slotsIn(store.hours.bookable, pickup ? null : store.deliveryHours) : [];
  const days = [...new Set(slots.map((s) => s.day))];
  const kept = slots.find((s) => s.at === choices.slot);
  const chosenDay = [day, kept?.day].find((d) => d && days.includes(d)) ?? days[0];
  const times = slots.filter((s) => s.day === chosenDay);
  const time = times.find((s) => s.at === choices.slot) ?? times[0];

  const { paymentMethods } = useMarket();
  const digital = paymentMethods.filter((m) => m !== 'cash');
  const cashAllowed = quote.data?.cashAllowed ?? true;
  // Only what this country has switched on. The first one is the usual one there.
  const first = digital[0] ?? 'cash';
  const chosen = choices.method ?? first;
  const method =
    chosen === 'cash' ? (cashAllowed ? 'cash' : first) : digital.includes(chosen) ? chosen : first;
  const byPhone = (PROMPT_METHODS as readonly string[]).includes(method);
  const [phone, setPhone] = useState(me ? formatPhone(me.phone) : '');
  const [editPhone, setEditPhone] = useState(false);
  const payer = normalisePhone(phone);
  /** The server says whether anything here has a minimum age, and what has to be agreed to. */
  const rule = quote.data?.restricted;
  const [isAdult, setIsAdult] = useState(false);
  const [agreed, setAgreed] = useState<string | null>(null);
  const makeDays = quote.data?.makeDays;

  const place = useMutation({
    mutationFn: async (confirmCode?: string) => {
      const order = await api('POST', '/v1/customer/orders', customerOrder, {
        clientKey: basket.checkoutKey(),
        businessId: basket.shop!.id,
        items: toItems(basket),
        fulfilment,
        ...(!pickup &&
          (recipient
            ? {
                recipientId: recipient.id,
                gift,
                showSender,
                ...(note.trim() && { message: note.trim() }),
                ...(confirmCode && { confirmCode }),
              }
            : address && { addressId: address.id })),
        ...(basket.code && { code: basket.code }),
        ...(basket.instructions.trim() && { instructions: basket.instructions.trim() }),
        ...(scheduled && !makeDays && time && { scheduledFor: new Date(time.at).toISOString() }),
        useCredit,
        paymentMethod: method,
        confirmAdult: isAdult,
        ...(rule && agreed === rule.version && { acceptTerms: agreed }),
        expectedTotal: quote.data!.total,
      });
      // The order exists now. If the prompt fails to send, the payment screen offers another.
      if (order.paymentMethod !== 'cash' && order.paymentStatus === 'unpaid')
        await api('POST', '/v1/payments/start', paymentStatusResponse, {
          orderId: order.id,
          method,
          ...(byPhone && { phone: payer }),
        }).catch(() => {});
      return order;
    },
    onSuccess: (order) => {
      void client.invalidateQueries({ queryKey: ['orders'] });
      if (recipient) {
        // The next order is for the customer again, unless they say otherwise.
        toMe();
        void client.invalidateQueries({ queryKey: ['recipients'] });
      }
      router.dismissTo('/home');
      if (order.paymentMethod !== 'cash')
        router.push({ pathname: '/pay/[id]', params: { id: order.id, phone: payer ?? '', method } });
      else router.push({ pathname: '/track/[id]', params: { id: order.id } });
      basket.clear();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'CONFIRM_NEEDED') setAsking(true);
      if (error instanceof ApiError && ['PRICE_CHANGED', 'TERMS_CHANGED'].includes(error.code))
        void quote.refetch();
      // The shop closed, paused or stopped taking orders for later while this page was open.
      if (error instanceof ApiError && CLOSED.includes(error.code)) void shop.refetch();
    },
  });

  if (!signedIn || (!basket.shop && !place.isPending && !place.isSuccess)) return <Redirect href="/basket" />;

  const minimum = quote.data?.minOrder ?? store?.minOrder ?? 0;
  const short = minimum - (quote.data?.subtotal ?? itemsTotal(basket));
  const total = quote.data ? formatMoney(quote.data.total) : '…';
  const ready =
    quote.data &&
    !quote.isFetching &&
    !quote.isPlaceholderData &&
    !quote.isError &&
    (pickup || (other ? recipient : address)) &&
    !shut &&
    short <= 0 &&
    (!scheduled || makeDays || time) &&
    (!byPhone || payer) &&
    (!rule || (isAdult && agreed === rule.version));

  return (
    <Screen
      title={t('checkout.title')}
      footer={
        <>
          {place.error && !place.isPending && !asking && (
            <ErrorText>
              {place.error instanceof OfflineError && onlineManager.isOnline()
                ? t('checkout.unsure')
                : message(place.error)}
            </ErrorText>
          )}
          <Button
            kind="orange"
            label={t('checkout.place', { total })}
            busy={place.isPending && !asking}
            disabled={!ready}
            onPress={() => place.mutate(undefined)}
          />
        </>
      }
    >
      <Text v="h3">{t('checkout.items')}</Text>
      <BasketLines quote={quote.data} locked={place.isPending} />
      {short > 0 && (
        <Text v="small" color={colors.orangeText}>
          {t('basket.minimum', { amount: formatMoney(short), min: formatMoney(minimum) })}
        </Text>
      )}
      <Text v="h3">{t('checkout.when')}</Text>
      {makeDays && (
        <Card>
          <Text v="strong">{makeText(makeDays)}</Text>
          <Text v="small">{t('checkout.makeBody', { shop: basket.shop?.name ?? '' })}</Text>
        </Card>
      )}
      {closed && <ClosedCard of={store.hours} more={t(shut ? 'basket.kept' : 'checkout.closed')} />}
      {!shut && (
        <Chips>
          {!closed && !makeDays && (
            <Chip
              accent="orange"
              label={t('checkout.asap')}
              on={!scheduled}
              onPress={() => choose({ later: false })}
            />
          )}
          {!makeDays && canLater && (
            <Chip
              accent="orange"
              label={t('checkout.schedule')}
              on={scheduled}
              onPress={() => choose({ later: true })}
            />
          )}
        </Chips>
      )}
      {scheduled && !makeDays && (
        <Card>
          <Chips>
            {days.map((d) => (
              <Chip
                key={d}
                label={d}
                on={d === chosenDay}
                onPress={() => {
                  setDay(d);
                  choose({ slot: null });
                }}
              />
            ))}
          </Chips>
          <Chips>
            {times.map((s) => (
              <Chip
                key={s.at}
                accent="orange"
                label={s.time}
                on={s.at === time?.at}
                onPress={() => choose({ slot: s.at })}
              />
            ))}
          </Chips>
          {!times.length && <Text>{t('checkout.noTimes')}</Text>}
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
      {!pickup && (people?.on || recipient) && (
        <Segments
          value={other ? 'other' : 'me'}
          onChange={(who) => {
            setChoosing(who === 'other');
            if (who === 'me') toMe();
            else if (!people?.recipients.length) router.push('/people/new');
          }}
          options={[
            { key: 'me', label: t('people.toMe') },
            { key: 'other', label: t('people.toOther') },
          ]}
        />
      )}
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
      ) : other ? (
        <>
          {(people?.recipients ?? [])
            .filter((r, i) => i < 3 || r.id === recipient?.id)
            .map((r) => (
              <Choice
                key={r.id}
                label={`${r.name} · ${r.estate}`}
                note={addressLine(r)}
                on={r.id === recipient?.id}
                onPress={() => sendTo(r)}
              />
            ))}
          <Row style={{ alignItems: 'stretch' }}>
            <Button
              kind="outline"
              style={{ flex: 1 }}
              label={t('people.add')}
              onPress={() => router.push('/people/new')}
            />
            {(people?.recipients.length ?? 0) > 0 && (
              <Button
                kind="outline"
                style={{ flex: 1 }}
                label={t('people.all')}
                onPress={() => router.push('/people')}
              />
            )}
          </Row>
          {recipient && (
            <Card>
              <Text v="small">{t('people.told', { name: recipient.name })}</Text>
              <Choice
                many
                label={t('gift.send')}
                note={t('gift.sendNote')}
                on={gift}
                onPress={() => setGift(!gift)}
              />
              <Field
                label={t(gift ? 'gift.message' : 'people.message')}
                value={note}
                onChangeText={setNote}
                maxLength={300}
                multiline
              />
              <Choice
                many
                label={t('gift.name', { name: me?.name ?? '' })}
                note={t(method === 'cash' ? 'gift.nameCash' : 'gift.nameNote')}
                on={showSender || method === 'cash'}
                onPress={() => setShowSender(!showSender)}
              />
              {rule && <Text v="small">{t('people.adult', { age: rule.minimumAge })}</Text>}
            </Card>
          )}
        </>
      ) : address ? (
        <Card>
          <Row>
            <MapPin size={22} color={colors.orange} />
            <View style={{ flex: 1 }}>
              <Text v="strong">{`${address.label} · ${address.estate}`}</Text>
              <Text v="small">{addressLine(address)}</Text>
            </View>
            <Pressable accessibilityRole="button" hitSlop={14} onPress={() => router.push('/addresses')}>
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
          onPress={() => router.push('/address/new')}
        />
      )}
      <Text v="h3">{t('checkout.payWith')}</Text>
      {digital.map((m) => {
        const prompt = (PROMPT_METHODS as readonly string[]).includes(m);
        return (
          <Choice
            key={m}
            tint={colors.green}
            label={t(`pay.method.${m}`)}
            note={
              prompt
                ? t('checkout.mpesaNote', { phone: payer ? formatPhone(payer) : phone })
                : t('pay.pageNote')
            }
            on={method === m}
            onPress={() => choose({ method: m })}
          >
            {method === m &&
              prompt &&
              (editPhone ? (
                <Field
                  label={t('checkout.mpesaPhone', { method: t(`pay.method.${m}`) })}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  maxLength={17}
                  error={payer ? undefined : here().phone.hint}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('common.change')}, ${t('checkout.mpesaPhone', { method: t(`pay.method.${m}`) })}`}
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
        );
      })}
      {cashAllowed ? (
        <Choice
          tint={colors.green}
          label={t(pickup ? 'checkout.cashPickup' : 'checkout.cash')}
          note={
            other
              ? t('people.cashNote', { name: recipient?.name ?? '', total })
              : t(pickup ? 'checkout.cashPickupNote' : 'checkout.cashNote', { total })
          }
          on={method === 'cash'}
          onPress={() => choose({ method: 'cash' })}
        />
      ) : (
        <Text v="small">{t(other ? 'people.noCash' : 'checkout.noCash')}</Text>
      )}
      {(quote.data?.creditAvailable ?? 0) > 0 && (
        <Choice
          many
          tint={colors.orange}
          label={t('checkout.credit', { amount: formatMoney(quote.data!.creditAvailable) })}
          on={useCredit}
          onPress={() => setUseCredit(!useCredit)}
        />
      )}
      {rule && (
        <>
          <Text v="h3">{t('checkout.restricted')}</Text>
          <Text v="small">{t('checkout.restrictedHours', { hours: rule.hours })}</Text>
          <Choice
            many
            label={t('checkout.adult', { age: rule.minimumAge })}
            note={t('product.adult')}
            on={isAdult}
            onPress={() => setIsAdult(!isAdult)}
          />
          <Card>
            <Text v="label">{t('checkout.terms')}</Text>
            <Text v="small">{rule.terms}</Text>
          </Card>
          <Choice
            many
            label={t('checkout.agree')}
            on={agreed === rule.version}
            onPress={() => setAgreed(agreed === rule.version ? null : rule.version)}
          />
        </>
      )}
      {quote.error && <ErrorText>{message(quote.error)}</ErrorText>}
      {quote.data && <Totals quote={quote.data} />}
      {asking && (
        <CodeSheet
          busy={place.isPending}
          error={
            place.error instanceof ApiError && place.error.code === 'CONFIRM_NEEDED' ? null : place.error
          }
          onCode={(code) => place.mutate(code)}
          onClose={() => {
            setAsking(false);
            place.reset();
          }}
        />
      )}
    </Screen>
  );
}

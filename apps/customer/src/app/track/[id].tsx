import { formatMoney } from '@kiosk/utilities';
import { customerOrder, okResponse, type CustomerOrder } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Check,
  ClipboardCheck,
  IdCard,
  MessageCircle,
  Phone,
  ReceiptText,
  Shield,
  Star,
} from '@kiosk/ui/icons';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { AmountRows } from '@/components/quote';
import { Bone, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import {
  Badge,
  Bar,
  Button,
  Card,
  colors,
  Confirm,
  Divider,
  ErrorText,
  font,
  IconButton,
  Line,
  Picture,
  Press,
  Row,
  Screen,
  Text,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { avatars } from '@kiosk/ui/brand';
import { reorder } from '@/lib/basket';
import { addressLine, useOrder, useProducts, useStore } from '@/lib/data';
import { badge, isClosed, progress, timeline } from '@/lib/order';
import { useTracking } from '@kiosk/api-client/live';
import { useAct } from '@kiosk/api-client/query';
import { ProductPicture } from '@kiosk/ui/product';
import { clock, dayName } from '@kiosk/utilities/time';
import { useBasket } from '@/stores/basket';

export default function Track() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const order = useOrder(id, 10_000);
  const o = order.data;
  return (
    <Screen
      title={o ? t('track.title', { number: o.number }) : ''}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/orders'))}
      refresh={{ busy: order.isRefetching && !order.isPending, go: () => void order.refetch() }}
    >
      <Loaded
        query={order}
        bones={
          <>
            <Bone height={60} />
            <Bone height={84} round={20} />
            <Bone height={320} round={20} />
          </>
        }
      >
        {(data) => <OrderDetail order={data} />}
      </Loaded>
    </Screen>
  );
}

function OrderDetail({ order }: { order: CustomerOrder }) {
  const router = useRouter();
  const client = useQueryClient();
  const store = useStore(order.business.id).data;
  const live = useTracking(order.id, !isClosed(order.status) && order.deliveryMode === 'kiosk_rider');
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api('POST', `/v1/customer/orders/${order.id}/cancel`, customerOrder),
    onSettled: () => {
      setAsking(false);
      void client.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  const shop = order.business.name;
  const closed = isClosed(order.status);
  const lost = order.status === 'cancelled' || order.status === 'rejected';
  const { label, tone } = badge(order);
  const unpaid =
    !closed && order.paymentMethod !== 'cash' && !['paid', 'refunded'].includes(order.paymentStatus);
  const pay = () => router.push({ pathname: '/pay/[id]', params: { id: order.id } });

  return (
    <>
      <Row>
        <View style={{ flex: 1 }}>
          <Text v="small">
            {order.scheduledFor && !closed
              ? t('track.scheduled', {
                  time: `${dayName(order.scheduledFor)}, ${clock(order.scheduledFor)}`,
                })
              : t(closed || !store || !order.address ? 'track.status' : 'track.expected')}
          </Text>
          <Text v="h1">
            {closed || !store || !order.address || order.scheduledFor
              ? t(label)
              : live?.etaMinutes
                ? t('track.eta', { n: live.etaMinutes })
                : t('common.minutes', store.minutes)}
          </Text>
        </View>
        <Badge label={t(label)} tone={tone} />
      </Row>
      {!lost && <Bar fraction={progress(order)} />}
      {unpaid && (
        <Card tint={colors.orangeTint}>
          <Text v="small" color={colors.charcoal}>
            {t('track.unpaid', { shop })}
          </Text>
          <Button kind="green" label={t('track.payNow', { total: formatMoney(order.total) })} onPress={pay} />
        </Card>
      )}
      {live && live.stage !== 'none' && live.stage !== 'delivered' && (
        <TrackMap tracking={live} viewer="customer" />
      )}
      {lost && (
        <Card tint={colors.sand}>
          <Text v="strong">
            {t(order.status === 'rejected' ? 'track.closedRejected' : 'track.closedCancelled', { shop })}
          </Text>
          {order.reason && <Text v="small">{order.reason}</Text>}
        </Card>
      )}
      {!closed &&
        order.shortages
          .filter((s) => s.status === 'asked')
          .map((s) => <Missing key={s.id} order={order} missing={s} />)}
      {order.recipient && <Receiver order={order} closed={closed} unpaid={unpaid} />}
      {order.deliveryPin && !unpaid && (
        <Card tint={colors.yellow}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text v="small" color={colors.charcoal}>
                {order.recipient
                  ? t('people.pin', { name: order.recipient.name })
                  : t(order.address ? 'track.pin' : 'track.pinPickup')}
              </Text>
              <Text
                accessibilityLabel={order.deliveryPin.split('').join(' ')}
                style={{
                  fontFamily: font.heavy,
                  fontSize: 30,
                  lineHeight: 34,
                  letterSpacing: 6,
                  marginTop: 4,
                }}
                color={colors.charcoal}
              >
                {order.deliveryPin}
              </Text>
            </View>
            <Shield size={28} color={colors.charcoal} />
          </Row>
        </Card>
      )}
      {order.rider && (
        <Card>
          <Row>
            <Picture source={avatars.rider} size={48} round={24} />
            <View style={{ flex: 1 }}>
              <Text v="strong">{order.rider.name}</Text>
              <Text v="small">
                {[
                  t(`vehicle.${order.rider.vehicle}`),
                  order.rider.plate,
                  order.rider.rating && `★ ${order.rider.rating.toFixed(1)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            {!closed && (
              <IconButton
                icon={Phone}
                size={18}
                color={colors.white}
                label={t('track.callRider', { name: order.rider.name })}
                onPress={() => void Linking.openURL(`tel:+${order.rider!.phone}`)}
                style={{ backgroundColor: colors.greenFill, borderBottomWidth: 0 }}
              />
            )}
          </Row>
        </Card>
      )}
      {order.carrier && !order.rider && (
        <Card>
          <Text v="strong">{t('track.carrier', { name: order.carrier, shop })}</Text>
        </Card>
      )}
      {order.idAge && !closed && (
        <Card tint={colors.orangeTint}>
          <Row>
            <IdCard size={22} color={colors.charcoal} />
            <Text v="small" color={colors.charcoal} style={{ flex: 1 }}>
              {t('track.id', { age: order.idAge })}
            </Text>
          </Row>
        </Card>
      )}
      {order.status === 'delivered' && <Rating order={order} />}
      {!lost && <Timeline order={order} />}
      <Card>
        <Text v="h3">{t('track.items')}</Text>
        {order.items.map((item, i) => (
          <View key={i} style={{ gap: 2 }}>
            <Line
              label={`${item.qty} × ${[
                item.name,
                item.variant,
                ...item.addons.map((a) => a.label),
                ...item.measurements.map((m) => `${m.label} ${m.value}`),
              ]
                .filter(Boolean)
                .join(' · ')}`}
              value={formatMoney(item.qty * item.unitPrice)}
            />
            {order.shortages
              .filter((s) => s.line === i && ['left_out', 'swapped'].includes(s.status))
              .map((s) => (
                <Text key={s.id} v="small" color={colors.orangeText}>
                  {s.status === 'swapped'
                    ? t('missing.swapped', { n: s.qty, name: s.offer?.name ?? '' })
                    : t('missing.leftOut', { n: s.qty })}
                </Text>
              ))}
          </View>
        ))}
        <AmountRows of={order} itemsLine={false} />
        {order.off > 0 && !lost && <Line label={t('missing.off')} value={`− ${formatMoney(order.off)}`} />}
        <Divider />
        <Line
          total
          label={
            unpaid || lost
              ? t('basket.total')
              : order.paymentMethod !== 'cash'
                ? t('track.paidMpesa', { method: t(`pay.method.${order.paymentMethod}`) })
                : t(order.paymentStatus === 'paid' ? 'track.paidCash' : 'track.payCash')
          }
          value={formatMoney(lost ? order.total : order.total - order.off)}
        />
        {order.off > 0 && !lost && order.paymentMethod !== 'cash' && (
          <Text v="small">{t('missing.refund', { amount: formatMoney(order.off) })}</Text>
        )}
      </Card>
      {order.business.returnsPolicy && (
        <Card>
          <Text v="label">{t('product.returns')}</Text>
          <Text v="small">{order.business.returnsPolicy}</Text>
        </Card>
      )}
      {cancel.error && <ErrorText>{message(cancel.error)}</ErrorText>}
      {closed && <OrderAgain order={order} />}
      {order.business.phone && (
        <Button
          kind="quiet"
          icon={Phone}
          label={t('track.callShop')}
          onPress={() => void Linking.openURL(`tel:+${order.business.phone}`)}
        />
      )}
      <Row style={{ alignItems: 'stretch' }}>
        {order.canCancel && (
          <Button
            kind="outline"
            style={{ flex: 1 }}
            label={t('track.cancel')}
            onPress={() => setAsking(true)}
          />
        )}
        <Button
          kind="outline"
          style={{ flex: 1 }}
          label={t('track.help')}
          onPress={() => router.push({ pathname: '/refund', params: { number: order.number } })}
        />
      </Row>
      <Button
        kind="outline"
        icon={ClipboardCheck}
        label={t('problem.report')}
        onPress={() => router.push({ pathname: '/report', params: { order: order.id } })}
      />
      <Button
        kind="quiet"
        icon={ReceiptText}
        label={t('receipt.title')}
        onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: order.id } })}
      />
      <Button
        kind="quiet"
        icon={MessageCircle}
        label={t('share.whatsapp')}
        onPress={() =>
          // Never the PIN, the address or anyone's number.
          void shareOnWhatsApp(t('track.shareText', { number: order.number, shop, status: t(label) }))
        }
      />
      <Confirm
        open={asking}
        title={t('track.cancelTitle')}
        body={t('track.cancelBody')}
        yes={t('track.cancelYes')}
        no={t('track.keep')}
        busy={cancel.isPending}
        onYes={() => cancel.mutate()}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

/** Who gets it, what they have been told, and what they said back. */
function Receiver({ order, closed, unpaid }: { order: CustomerOrder; closed: boolean; unpaid: boolean }) {
  const router = useRouter();
  const r = order.recipient!;
  const told = r.notices.at(-1);
  return (
    <Card>
      <Row>
        <View style={{ flex: 1 }}>
          <Text v="strong">{t('people.for', { name: r.name })}</Text>
          <Text v="small">{order.address && `${order.address.estate} · ${addressLine(order.address)}`}</Text>
        </View>
        {r.gift && <Badge label={t('gift.badge')} tone="orange" />}
        {!closed && (
          <IconButton
            icon={Phone}
            size={18}
            color={colors.white}
            label={t('track.callRider', { name: r.name })}
            onPress={() => void Linking.openURL(`tel:+${r.phone}`)}
            style={{ backgroundColor: colors.greenFill, borderBottomWidth: 0 }}
          />
        )}
      </Row>
      {!closed &&
        r.said.map((what) => (
          <Card key={what} tint={colors.orangeTint} pad={12}>
            <Text v="small" color={colors.charcoal}>
              {t(`people.said.${what}`, { name: r.name })}
            </Text>
          </Card>
        ))}
      {r.message && <Text v="small">“{r.message}”</Text>}
      <Text v="small">
        {unpaid
          ? t('people.toldLater', { name: r.name })
          : told
            ? t(told.sent ? 'people.smsSent' : 'people.smsFailed', { name: r.name, time: clock(told.at) })
            : t('people.smsSoon', { name: r.name })}
      </Text>
      {r.link && !unpaid && (
        <>
          <Button
            small
            kind="outline"
            icon={MessageCircle}
            label={t('people.share')}
            onPress={() => void shareOnWhatsApp(t('people.shareText', { link: r.link! }))}
          />
          <Text v="tiny">{t('people.shareNote', { name: r.name })}</Text>
        </>
      )}
      {r.canChange && (
        <Button
          small
          kind="quiet"
          label={t('change.title')}
          onPress={() => router.push({ pathname: '/change/[id]', params: { id: order.id } })}
        />
      )}
    </Card>
  );
}

function Timeline({ order }: { order: CustomerOrder }) {
  const steps = timeline(order);
  return (
    <Card gap={0}>
      {steps.map((step, i) => (
        <View
          key={step.label}
          accessible
          accessibilityLabel={`${t(step.label, { shop: order.business.name })}, ${
            step.state === 'now' ? t('track.now') : step.at ? clock(step.at) : ''
          }`}
          style={{ flexDirection: 'row', gap: 12 }}
        >
          <View style={{ alignItems: 'center' }}>
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor:
                  step.state === 'done' ? colors.green : step.state === 'now' ? colors.orange : colors.line,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {step.state === 'done' && <Check size={14} color={colors.white} strokeWidth={3} />}
            </View>
            {i < steps.length - 1 && (
              <View
                style={{
                  flex: 1,
                  width: 2,
                  minHeight: 18,
                  backgroundColor: step.state === 'done' ? colors.green : colors.line,
                }}
              />
            )}
          </View>
          <View style={{ flex: 1, paddingBottom: 14 }}>
            <Text
              v="strong"
              color={step.state === 'next' ? colors.muted : undefined}
              style={step.state === 'next' ? { fontFamily: font.medium } : null}
            >
              {t(step.label, { shop: order.business.name })}
            </Text>
            <Text v="tiny">
              {step.state === 'now' ? t('track.now') : step.at && step.state === 'done' ? clock(step.at) : ''}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}

/** Nothing is changed without them. Leaving it out, or taking the other thing, only ever makes it cheaper. */
function Missing({
  order,
  missing: s,
}: {
  order: CustomerOrder;
  missing: CustomerOrder['shortages'][number];
}) {
  const client = useQueryClient();
  const [sure, setSure] = useState(false);
  const decide = useAct(
    (answer: 'left_out' | 'swapped' | 'cancelled') =>
      api('POST', `/v1/customer/orders/${order.id}/shortages/${s.id}`, customerOrder, { answer }),
    ['orders'],
    (next) => client.setQueryData(['orders', order.id], next),
  );
  const cash = order.paymentMethod === 'cash';
  const pick = (answer: 'left_out' | 'swapped', label: string, kind: 'green' | 'outline') => (
    <Button
      kind={kind}
      label={label}
      busy={decide.isPending && decide.variables === answer}
      disabled={decide.isPending}
      onPress={() => decide.mutate(answer)}
    />
  );
  return (
    <Card tint={colors.orangeTint}>
      <Text v="h3">{t('missing.title', { n: s.qty, name: s.name })}</Text>
      {s.offer && (
        <Row gap={12}>
          <ProductPicture image={s.offer.image} name={s.offer.name} size={56} />
          <View style={{ flex: 1 }}>
            <Text v="small" color={colors.charcoal}>
              {t('missing.offers', { shop: order.business.name })}
            </Text>
            <Text v="strong">{`${s.qty} × ${s.offer.name}`}</Text>
            <Text v="small" color={colors.charcoal}>
              {t('missing.each', { price: formatMoney(s.offer.price) })}
            </Text>
          </View>
        </Row>
      )}
      <Text v="small" color={colors.charcoal}>
        {t(cash ? 'missing.cash' : 'missing.paid')}
      </Text>
      {s.offer &&
        pick(
          'swapped',
          s.offSwapped ? t('missing.takeLess', { amount: formatMoney(s.offSwapped) }) : t('missing.take'),
          'green',
        )}
      {(s.offer === null || order.items.length > 1 || order.items[0]!.qty > s.qty) &&
        pick(
          'left_out',
          t('missing.leave', { amount: formatMoney(s.offLeft) }),
          s.offer ? 'outline' : 'green',
        )}
      <Button
        kind="quiet"
        label={t('track.cancel')}
        disabled={decide.isPending}
        onPress={() => setSure(true)}
      />
      {decide.error && <ErrorText>{message(decide.error)}</ErrorText>}
      <Confirm
        open={sure}
        title={t('track.cancelTitle')}
        body={t(cash ? 'missing.cancelCash' : 'missing.cancelPaid')}
        yes={t('track.cancelYes')}
        no={t('track.keep')}
        busy={decide.isPending}
        onYes={() => decide.mutate('cancelled', { onSettled: () => setSure(false) })}
        onClose={() => setSure(false)}
      />
    </Card>
  );
}

function Rating({ order }: { order: CustomerOrder }) {
  return (
    <Card>
      <Stars
        order={order}
        who="rating"
        given={order.rating}
        ask={t('track.rate', { shop: order.business.name })}
      />
      {order.forRider && (
        <>
          <Divider />
          <Stars order={order} who="rider" given={order.forRider.rating} ask={t('track.rateRider')} />
        </>
      )}
    </Card>
  );
}

function Stars({
  order,
  who,
  given: before,
  ask,
}: {
  order: CustomerOrder;
  who: 'rating' | 'rider';
  given: number | null;
  ask: string;
}) {
  const client = useQueryClient();
  const rate = useMutation({
    mutationFn: (stars: number) =>
      api('POST', `/v1/customer/orders/${order.id}/rating`, okResponse, { [who]: stars }),
    onSettled: () => client.invalidateQueries({ queryKey: ['orders'] }),
  });
  const given = before ?? (rate.isPending || rate.isSuccess ? rate.variables : null);
  return (
    <View style={{ gap: 6 }}>
      <Text v="strong">{ask}</Text>
      {given !== null && <Text v="small">{t('track.rated', { n: given })}</Text>}
      <Row gap={4}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Press
            key={n}
            accessibilityRole="button"
            accessibilityLabel={`${ask} ${t('track.star', { n })}`}
            disabled={given !== null}
            onPress={() => rate.mutate(n)}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Star
              size={28}
              color={given && n <= given ? colors.orange : colors.muted}
              fill={given && n <= given ? colors.orange : 'none'}
            />
          </Press>
        ))}
      </Row>
      {rate.error && <ErrorText>{message(rate.error)}</ErrorText>}
    </View>
  );
}

function OrderAgain({ order }: { order: CustomerOrder }) {
  const router = useRouter();
  const store = useStore(order.business.id).data;
  const products = useProducts(order.business.id).data;
  const replace = useBasket((s) => s.replace);
  const [note, setNote] = useState('');
  if (!store || !products) return null;
  return (
    <>
      <Button
        kind="orange"
        label={t('track.reorder')}
        onPress={() => {
          const { basket, missing } = reorder(order, products.products, {
            id: store.id,
            name: store.name,
            cover: store.cover,
          });
          if (!basket.lines.length) return setNote(t('track.reorderNone'));
          replace(basket);
          setNote(missing.length ? t('track.reorderMissing', { names: missing.join(', ') }) : '');
          router.push('/basket');
        }}
      />
      {note !== '' && <Text v="small">{note}</Text>}
    </>
  );
}

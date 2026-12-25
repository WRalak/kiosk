import type { DELIVERY_MODES } from '@kiosk/shared-types';
import { formatMoney, formatPhone } from '@kiosk/utilities';
import { businessOrder, carriersResponse } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Camera,
  Check,
  Gift,
  MapPin,
  MessageCircle,
  MessageSquare,
  Motorbike,
  Phone,
  ShoppingBag,
  User,
  type LucideIcon,
} from '@kiosk/ui/icons';
import { useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import type { z } from 'zod';
import { paidLabel, shopBadge } from '@/components/shop-order';
import { ProductPicture } from '@kiosk/ui/product';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import {
  Badge,
  Button,
  Card,
  Choice,
  colors,
  Divider,
  ErrorText,
  Field,
  Line,
  Picture,
  Row,
  Screen,
  Sheet,
  Text,
} from '@kiosk/ui';
import { takePhoto, upload, type Picked } from '@kiosk/ui/files';
import { PinBoxes } from '@kiosk/ui/pin';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { t, type Key } from '@/i18n';
import { api } from '@kiosk/api-client';
import { avatars } from '@kiosk/ui/brand';
import { useTracking } from '@kiosk/api-client/live';
import { clock, dayName } from '@kiosk/utilities/time';
import { useAct, useLoad } from '@kiosk/api-client/query';
import { useShop, useShopOrder, useShopProducts } from '@/lib/work';

type Mode = (typeof DELIVERY_MODES)[number];
type Order = z.output<typeof businessOrder>;
type Move = { status: string; reason?: string; deliveryMode?: Mode; staffId?: string };
const LEAVE: { mode: Mode; icon: LucideIcon }[] = [
  { mode: 'kiosk_rider', icon: Motorbike },
  { mode: 'own_staff', icon: User },
  { mode: 'pickup', icon: ShoppingBag },
];

export default function BusinessOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const key = ['orders', id];
  const order = useShopOrder(id);
  const [asking, setAsking] = useState<'rejected' | 'cancelled' | null>(null);
  const [reason, setReason] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [handing, setHanding] = useState(false);
  const [sending, setSending] = useState(false);
  const move = useAct(
    (body: Move) => api('POST', `/v1/business/orders/${id}/status`, businessOrder, body),
    ['orders', 'home', 'finance'],
    (next) => {
      client.setQueryData(key, next);
      setAsking(null);
      setLeaving(false);
      setSending(false);
      setReason('');
    },
  );
  const o = order.data;
  const go = (label: Key, body: Move) => (
    <Button
      kind="green"
      style={{ flex: 1 }}
      label={t(label)}
      busy={move.isPending && move.variables.status === body.status}
      disabled={move.isPending}
      onPress={() => move.mutate(body)}
    />
  );
  const stop = (status: 'rejected' | 'cancelled') => (
    <Button
      kind="outline"
      style={{ flex: 0.6 }}
      label={t(status === 'rejected' ? 'shopOrder.reject' : 'common.cancel')}
      disabled={move.isPending}
      onPress={() => setAsking(status)}
    />
  );
  const pickup = o && !o.address;
  const own = o?.deliveryMode === 'own_staff';
  const carriers = useLoad(['carriers'], () => api('GET', '/v1/business/carriers', carriersResponse), {
    enabled: o?.status === 'ready' && own,
  }).data?.staff;
  const actions = !o ? null : o.status === 'pending' ? (
    <Row>
      {stop('rejected')}
      {go('shopOrder.accept', { status: 'accepted' })}
    </Row>
  ) : o.status === 'accepted' ? (
    <Row>
      {stop('cancelled')}
      {go('shopOrder.start', { status: 'preparing' })}
    </Row>
  ) : o.status === 'preparing' ? (
    <Row>
      {stop('cancelled')}
      {pickup ? (
        go('shopOrder.readyPickup', { status: 'ready', deliveryMode: 'pickup' })
      ) : (
        <Button
          kind="green"
          style={{ flex: 1 }}
          label={t('shopOrder.ready')}
          onPress={() => setLeaving(true)}
        />
      )}
    </Row>
  ) : o.status === 'ready' && own ? (
    <Button
      kind="green"
      style={{ flex: 1 }}
      label={t('shopOrder.left')}
      busy={move.isPending}
      onPress={() =>
        (carriers?.length ?? 0) > 1
          ? setSending(true)
          : move.mutate({
              status: 'on_the_way',
              ...(carriers?.[0] && { staffId: carriers[0].id }),
            })
      }
    />
  ) : (o.status === 'ready' && o.deliveryMode === 'pickup') || (o.status === 'on_the_way' && own) ? (
    <Button
      kind="green"
      style={{ flex: 1 }}
      label={t(pickup ? 'shopOrder.collected' : 'shopOrder.delivered')}
      onPress={() => {
        move.reset();
        setHanding(true);
      }}
    />
  ) : null;
  return (
    <Screen
      title={o ? t('track.title', { number: o.number }) : ''}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/orders'))}
      refresh={{ busy: order.isRefetching && !order.isPending, go: () => void order.refetch() }}
      footer={
        actions && (
          <>
            {move.error && !asking && <ErrorText>{message(move.error)}</ErrorText>}
            {actions}
          </>
        )
      }
    >
      <Loaded query={order} bones={<Bones of="row" count={5} />}>
        {(data) => <Details order={data} />}
      </Loaded>
      {o && (
        <HandOver
          open={handing}
          order={o}
          onClose={() => setHanding(false)}
          onDone={(next) => {
            client.setQueryData(key, next);
            setHanding(false);
          }}
        />
      )}
      <Sheet open={sending} onClose={() => setSending(false)} title={t('shopOrder.who')}>
        {carriers?.map((c) => (
          <Button
            key={c.id}
            kind="quiet"
            icon={User}
            label={c.you ? t('shopOrder.me', { name: c.name }) : c.name}
            disabled={move.isPending}
            onPress={() => move.mutate({ status: 'on_the_way', staffId: c.id })}
          />
        ))}
        {move.error && <ErrorText>{message(move.error)}</ErrorText>}
      </Sheet>
      <LeaveSheet
        open={leaving}
        busy={move.isPending}
        error={move.error}
        onClose={() => setLeaving(false)}
        onPick={(deliveryMode) => move.mutate({ status: 'ready', deliveryMode })}
      />
      <Sheet
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking === 'rejected' ? 'shopOrder.rejectTitle' : 'shopOrder.cancelTitle')}
      >
        <Field
          label={t('shopOrder.why')}
          note={t('shopOrder.whyNote')}
          value={reason}
          onChangeText={setReason}
          maxLength={300}
          placeholder={t('shopOrder.whyHint')}
          error={asking && move.error ? message(move.error) : undefined}
        />
        <Button
          kind="red"
          label={t(asking === 'rejected' ? 'shopOrder.rejectYes' : 'track.cancelYes')}
          disabled={reason.trim().length < 3}
          busy={move.isPending}
          onPress={() => asking && move.mutate({ status: asking, reason: reason.trim() })}
        />
        <Button kind="outline" label={t('track.keep')} onPress={() => setAsking(null)} />
      </Sheet>
    </Screen>
  );
}

/** The customer has the order: their PIN, or a photo when they can't give it. The server checks both. */
function HandOver({
  open,
  order: o,
  onClose,
  onDone,
}: {
  open: boolean;
  order: Order;
  onClose: () => void;
  onDone: (next: Order) => void;
}) {
  const [pin, setPin] = useState('');
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [idSeen, setIdSeen] = useState(false);
  const shoot = useMutation({ mutationFn: takePhoto, onSuccess: (p) => p && setPhoto(p) });
  const finish = useAct(
    async () =>
      api('POST', `/v1/business/orders/${o.id}/status`, businessOrder, {
        status: 'delivered',
        idChecked: idSeen,
        ...(photo ? { photo: await upload('proof', photo) } : { pin }),
      }),
    ['orders', 'home', 'finance'],
    onDone,
  );
  const error = finish.error ?? shoot.error;
  return (
    <Sheet open={open} onClose={onClose} title={t('shopOrder.handTitle')}>
      <Text>
        {t(o.paymentMethod === 'cash' ? 'shopOrder.handCash' : 'shopOrder.handBody', {
          amount: formatMoney(o.total),
        })}
      </Text>
      {photo ? (
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel={t('hand.photo')}
          resizeMode="cover"
          style={{ height: 200, borderRadius: 14 }}
        />
      ) : (
        <>
          <Text v="h3">{t('hand.pin')}</Text>
          <Text v="small">
            {o.recipient ? t('hand.pinOther', { name: o.recipient.name }) : t('hand.pinNote')}
          </Text>
          <PinBoxes
            value={pin}
            wrong={Boolean(finish.error)}
            onChange={(v) => {
              finish.reset();
              setPin(v);
            }}
          />
        </>
      )}
      {o.idAge && (
        <Choice
          many
          label={t('hand.id', { age: o.idAge })}
          note={t('hand.idNote')}
          on={idSeen}
          onPress={() => setIdSeen(!idSeen)}
        />
      )}
      {error && <ErrorText>{message(error)}</ErrorText>}
      <Button
        kind="green"
        label={t(photo ? 'hand.photoSend' : o.address ? 'shopOrder.delivered' : 'shopOrder.collected')}
        disabled={(!photo && pin.length < 4) || (Boolean(o.idAge) && !idSeen)}
        busy={finish.isPending}
        onPress={() => finish.mutate()}
      />
      <Button
        small
        kind="quiet"
        icon={photo ? Camera : undefined}
        label={t(photo ? 'doc.retake' : 'hand.noPin')}
        busy={shoot.isPending}
        disabled={finish.isPending}
        onPress={() => {
          finish.reset();
          shoot.mutate();
        }}
      />
      <Button kind="outline" label={t('common.close')} onPress={onClose} />
    </Sheet>
  );
}

function LeaveSheet({
  open,
  busy,
  error,
  onClose,
  onPick,
}: {
  open: boolean;
  busy: boolean;
  error: Error | null;
  onClose: () => void;
  onPick: (mode: Mode) => void;
}) {
  const modes = useShop().data?.deliveryModes ?? [];
  // A customer who asked for delivery always gets it, so "collect" isn't offered here.
  const shown = LEAVE.filter((l) => l.mode !== 'pickup' && modes.includes(l.mode));
  return (
    <Sheet open={open} onClose={onClose} title={t('leave.title')}>
      {(shown.length ? shown : LEAVE.slice(0, 1)).map(({ mode, icon: Icon }) => (
        <Pressable key={mode} accessibilityRole="button" disabled={busy} onPress={() => onPick(mode)}>
          <Card>
            <Row gap={12}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: colors.sand,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon size={22} color={mode === 'kiosk_rider' ? colors.green : colors.charcoal} />
              </View>
              <View style={{ flex: 1 }}>
                <Text v="strong">{t(`leave.${mode}`)}</Text>
                <Text v="small">{t(`leave.${mode}Note`)}</Text>
              </View>
            </Row>
          </Card>
        </Pressable>
      ))}
      {error && <ErrorText>{message(error)}</ErrorText>}
      <Button kind="outline" label={t('common.close')} busy={busy} onPress={onClose} />
    </Sheet>
  );
}

/** The buyer pays, somebody else receives. The shop needs their name for the bag, and for a gift, what goes on the card. */
function ForOther({ to }: { to: NonNullable<Order['recipient']> }) {
  const phones = [to.phone, to.altPhone].filter((p) => p !== null);
  return (
    <Card tint={colors.yellowTint}>
      <Row>
        <Gift size={22} color={colors.charcoal} />
        <View style={{ flex: 1 }}>
          <Text v="strong">{t(to.gift ? 'other.gift' : 'other.badge')}</Text>
          <Text color={colors.charcoal}>{t('shopOrder.receives', { name: to.name })}</Text>
        </View>
      </Row>
      <Text v="small" color={colors.charcoal}>
        {t(to.gift ? 'shopOrder.giftNote' : 'shopOrder.otherNote')}
      </Text>
      {to.message && (
        <>
          <Text v="label">{t('shopOrder.card')}</Text>
          <Text color={colors.charcoal}>“{to.message}”</Text>
        </>
      )}
      {phones.map((phone) => (
        <Button
          key={phone}
          small
          kind="quiet"
          icon={Phone}
          label={t('shopOrder.callReceiver', { phone: formatPhone(phone) })}
          onPress={() => void Linking.openURL(`tel:+${phone}`)}
        />
      ))}
    </Card>
  );
}

function Details({ order: o }: { order: Order }) {
  const products = useShopProducts().data?.products;
  const router = useRouter();
  const state = shopBadge(o.status);
  const paid = paidLabel(o);
  const fees = o.total + o.discount - o.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const riding = ['rider_assigned', 'picked_up', 'on_the_way'].includes(o.status);
  const track = useTracking(o.id, riding && o.deliveryMode === 'kiosk_rider');
  return (
    <>
      <Row>
        <View style={{ flex: 1 }}>
          <Text v="h2">#{o.number}</Text>
          <Text v="small">
            {[
              t('shopOrder.placed', { time: clock(o.placedAt) }),
              o.scheduledFor
                ? t('track.scheduled', { time: `${dayName(o.scheduledFor)}, ${clock(o.scheduledFor)}` })
                : t('checkout.asap'),
            ].join(' · ')}
          </Text>
        </View>
        <Badge label={t(state.label)} tone={state.tone} />
      </Row>
      {o.reason && (
        <Card tint={colors.sand}>
          <Text color={colors.charcoal}>{o.reason}</Text>
        </Card>
      )}
      <Card>
        <Row>
          <Picture source={avatars.customer} size={40} round={20} />
          <View style={{ flex: 1 }}>
            {o.recipient && <Text v="tiny">{t('shopOrder.buyer')}</Text>}
            <Text v="strong">{o.customer.name}</Text>
            {o.customer.phone && <Text v="small">{formatPhone(o.customer.phone)}</Text>}
          </View>
          {o.customer.phone && (
            <Button
              small
              kind="quiet"
              icon={Phone}
              label={t('common.call')}
              onPress={() => void Linking.openURL(`tel:+${o.customer.phone}`)}
            />
          )}
        </Row>
        <Row gap={8} style={{ alignItems: 'flex-start' }}>
          <MapPin size={16} color={colors.muted} style={{ marginTop: 2 }} />
          <Text v="small" style={{ flex: 1 }}>
            {o.address
              ? [
                  o.address.estate,
                  o.address.house,
                  o.address.building,
                  o.address.street,
                  o.address.landmark,
                  o.address.directions,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : t('shopOrder.collects')}
          </Text>
        </Row>
        {o.instructions && (
          <Row gap={8} style={{ alignItems: 'flex-start' }}>
            <MessageSquare size={16} color={colors.muted} style={{ marginTop: 2 }} />
            <Text v="small" color={colors.charcoal} style={{ flex: 1 }}>
              “{o.instructions}”
            </Text>
          </Row>
        )}
      </Card>
      {o.recipient && <ForOther to={o.recipient} />}
      {o.idAge && (
        <Card tint={colors.orangeTint}>
          <Text v="strong">{t('hand.age', { age: o.idAge })}</Text>
        </Card>
      )}
      {o.carrier && (
        <Card>
          <Text v="strong">{t('shopOrder.carrier', { name: o.carrier })}</Text>
        </Card>
      )}
      {track && track.stage !== 'none' && track.stage !== 'delivered' && (
        <Card>
          <Text v="h3">{t('shopOrder.rider')}</Text>
          <TrackMap tracking={track} viewer="business" />
        </Card>
      )}
      {o.rider && (
        <Card>
          <Row>
            <Picture source={avatars.rider} size={40} round={20} />
            <View style={{ flex: 1 }}>
              <Text v="strong">{o.rider.name}</Text>
              <Text v="small">{o.rider.plate ?? t('role.rider')}</Text>
            </View>
            {riding && (
              <Button
                small
                kind="quiet"
                icon={Phone}
                label={t('common.call')}
                onPress={() => void Linking.openURL(`tel:+${o.rider!.phone}`)}
              />
            )}
          </Row>
        </Card>
      )}
      <Card>
        <Text v="h3">{t('track.items')}</Text>
        {o.items.map((item, i) => (
          <Row key={i}>
            <ProductPicture
              image={products?.find((p) => p.id === item.productId)?.images[0] ?? null}
              name={item.name}
              size={44}
            />
            <View style={{ flex: 1 }}>
              <Text v="strong">{`${item.qty}× ${item.name}`}</Text>
              {(item.variant || item.addons.length > 0) && (
                <Text v="tiny">
                  {[item.variant, ...item.addons.map((a) => a.label)].filter(Boolean).join(' · ')}
                </Text>
              )}
              {item.measurements.map((m) => (
                <Text key={m.label} v="small" color={colors.charcoal}>
                  {`${m.label}: ${m.value}`}
                </Text>
              ))}
              {item.note && (
                <Text v="tiny" color={colors.orangeText}>
                  “{item.note}”
                </Text>
              )}
            </View>
            <Text v="strong">{formatMoney(item.qty * item.unitPrice)}</Text>
          </Row>
        ))}
        <Divider />
        {o.discount > 0 && <Line label={t('basket.discount')} value={`− ${formatMoney(o.discount)}`} />}
        {fees > 0 && <Line label={t('shopOrder.fees')} value={formatMoney(fees)} />}
        <Line total label={t('shopOrder.customerPays')} value={formatMoney(o.total)} />
        <Row>
          <Text style={{ flex: 1 }}>{t('pay.title')}</Text>
          <Badge label={t(paid.label)} tone={paid.tone} />
        </Row>
      </Card>
      {o.history.length > 1 && (
        <Card gap={6}>
          {o.history.map((h, i) => (
            <Row key={i} gap={12}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: colors.green,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Check size={13} color={colors.white} strokeWidth={3} />
              </View>
              <Text color={colors.charcoal} style={{ flex: 1 }}>
                {t(h.status === 'pending' ? 'track.placed' : `status.${h.status}`)}
              </Text>
              <Text v="tiny">{clock(h.at)}</Text>
            </Row>
          ))}
        </Card>
      )}
      <Button
        kind="quiet"
        icon={MessageCircle}
        label={t('share.whatsapp')}
        onPress={() =>
          // For the kitchen or the shop floor: what to pack and when. Never who the customer is or where they live.
          void shareOnWhatsApp(
            t('shopOrder.shareText', {
              number: o.number,
              items: o.items
                .map(
                  (i) =>
                    `${i.qty} × ${[i.name, i.variant, ...i.addons.map((a) => a.label), ...i.measurements.map((m) => `${m.label} ${m.value}`), i.note].filter(Boolean).join(', ')}`,
                )
                .join('\n'),
              when: o.scheduledFor
                ? `${dayName(o.scheduledFor)}, ${clock(o.scheduledFor)}`
                : t('checkout.asap'),
            }),
          )
        }
      />
      <Button
        kind="quiet"
        label={t('shopOrder.problem')}
        onPress={() => router.push({ pathname: '/support', params: { order: o.id, number: o.number } })}
      />
    </>
  );
}

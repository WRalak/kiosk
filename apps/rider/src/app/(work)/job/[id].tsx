import { formatMoney } from '@kiosk/utilities';
import { okResponse, riderJob, type RiderJob } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, MapPin, Navigation, Phone, Shield, Store } from '@kiosk/ui/icons';
import { useRef, useState, type ComponentRef } from 'react';
import { Linking, Platform, Pressable, TextInput, View } from 'react-native';
import { Bone, Loaded, message } from '@kiosk/ui/states';
import { TrackMap } from '@kiosk/ui/track';
import {
  Button,
  Card,
  Choice,
  colors,
  Confirm,
  ErrorText,
  font,
  Line,
  Picture,
  Row,
  Screen,
  Text,
  Tip,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api, OfflineError } from '@kiosk/api-client';
import { avatars } from '@kiosk/ui/brand';
import { useTracking } from '@kiosk/api-client/live';
import { useAct } from '@kiosk/api-client/query';
import { useJob } from '@/lib/work';

type Drop = RiderJob['drops'][number];
const MONEY = ['jobs', 'rider', 'earnings', 'history'];

/** Opens the phone's own maps app with directions. */
function navigateTo({ lng, lat }: { lng: number; lat: number }, label: string) {
  const web = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const app = Platform.select({
    ios: `maps://?daddr=${lat},${lng}`,
    android: `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(label)})`,
    default: web,
  });
  Linking.openURL(app).catch(() => void Linking.openURL(web));
}

export default function JobPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const job = useJob(id);
  return job.data ? (
    <Job key={id} job={job.data} />
  ) : (
    <Screen title="">
      <Loaded query={job} bones={<Bone height={200} round={18} />}>
        {() => null}
      </Loaded>
    </Screen>
  );
}

function Job({ job }: { job: RiderJob }) {
  const router = useRouter();
  const client = useQueryClient();
  const key = ['jobs', job.id];
  const [asking, setAsking] = useState(false);
  const drop = job.drops.find((d) => d.status === 'waiting');
  const track = useTracking(drop?.orderId, Boolean(drop));
  const collected = useAct(
    () => api('POST', `/v1/rider/jobs/${job.id}/pickup`, riderJob),
    ['jobs'],
    (next) => client.setQueryData(key, next),
    // No money moves here, and the server takes it once, so it can wait for a signal and go by itself.
    { networkMode: 'online', retry: (count, error) => error instanceof OfflineError && count < 5 },
  );
  const home = () => {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/home');
  };
  const release = useAct(
    () => api('POST', `/v1/rider/jobs/${job.id}/release`, okResponse),
    ['jobs', 'rider'],
    home,
  );
  if (!drop) return <Done job={job} home={home} />;
  const map = track && track.stage !== 'none' && <TrackMap tracking={track} viewer="rider" />;

  if (job.status === 'accepted') {
    const { pickup } = job;
    const waiting = job.drops.filter((d) => d.status === 'waiting');
    return (
      <Screen
        title={t('job.pickup')}
        onBack={() => (router.canGoBack() ? router.back() : home())}
        footer={
          <>
            {collected.isPaused && (
              <Text v="small" accessibilityRole="alert">
                {t('job.waiting')}
              </Text>
            )}
            {collected.error && <ErrorText>{message(collected.error)}</ErrorText>}
            <Button
              kind="green"
              label={t('job.picked')}
              busy={collected.isPending}
              onPress={() => collected.mutate()}
            />
          </>
        }
      >
        {map}
        <Card>
          <Row gap={12}>
            <Store size={24} color={colors.charcoal} />
            <View style={{ flex: 1 }}>
              <Text v="name">{pickup.name}</Text>
              <Text v="small">{`${pickup.estate} · ${pickup.landmark}`}</Text>
            </View>
          </Row>
          <Links at={pickup.at} label={pickup.name} phone={pickup.phone} call={t('job.callShop')} />
        </Card>
        <Card>
          <Text v="h3">
            {t(waiting.length > 1 ? 'job.collectMany' : 'job.collectOne', {
              n: waiting.length,
              list: waiting.map((d) => `#${d.number}`).join(', '),
            })}
          </Text>
          <Text v="small">{t('job.check')}</Text>
          {waiting.map((d) => (
            <Line key={d.orderId} label={`#${d.number}`} value={t('job.items', { n: d.items })} />
          ))}
        </Card>
        <Button kind="quiet" label={t('job.release')} onPress={() => setAsking(true)} />
        <Confirm
          open={asking}
          title={t('job.releaseTitle')}
          body={release.error ? message(release.error) : t('job.releaseBody')}
          yes={t('job.release')}
          no={t('job.keep')}
          busy={release.isPending}
          onYes={() => release.mutate()}
          onClose={() => setAsking(false)}
        />
      </Screen>
    );
  }

  const number = job.drops.indexOf(drop) + 1;
  return (
    <Screen
      title={t('job.drop', { n: number, of: job.drops.length })}
      onBack={() => (router.canGoBack() ? router.back() : home())}
      footer={
        <Button
          kind="outline"
          label={t('job.cant')}
          onPress={() => router.push({ pathname: '/failed/[id]', params: { id: drop.orderId, job: job.id } })}
        />
      }
    >
      <Button
        small
        kind="quiet"
        icon={Shield}
        label={t('safety.title')}
        onPress={() => router.push('/safety')}
      />
      {map}
      <Card>
        <Row gap={12}>
          <Picture source={avatars.customer} size={44} round={22} />
          <View style={{ flex: 1 }}>
            <Text v="name">{drop.customer}</Text>
            <Text v="small">{`${drop.estate} · #${drop.number}`}</Text>
          </View>
        </Row>
        <Text color={colors.charcoal}>
          {[drop.house, drop.building, drop.street].filter(Boolean).join(' · ')}
        </Text>
        {/* What people there would say out loud, so it is the easiest line to read. */}
        <Tip icon={MapPin} tint={colors.yellowTint}>
          {drop.landmark}
        </Tip>
        {drop.directions && <Text color={colors.charcoal}>{drop.directions}</Text>}
        {drop.instructions && <Text v="small">“{drop.instructions}”</Text>}
        <Links at={drop.at} label={drop.customer} phone={drop.phone} call={t('common.call')} />
      </Card>
      {drop.idAge && (
        <Card tint={colors.orangeTint}>
          <Text v="strong">{t('hand.age', { age: drop.idAge })}</Text>
        </Card>
      )}
      {drop.collectCash > 0 && (
        <Card tint={colors.orangeTint}>
          <Text v="h3">{t('job.cash', { amount: formatMoney(drop.collectCash) })}</Text>
          <Text v="small" color={colors.charcoal}>
            {t('job.cashNote')}
          </Text>
        </Card>
      )}
      <Pin key={drop.orderId} drop={drop} jobId={job.id} />
    </Screen>
  );
}

function Links({
  at,
  label,
  phone,
  call,
}: {
  at: { lng: number; lat: number };
  label: string;
  phone: string | null;
  call: string;
}) {
  return (
    <Row>
      <Button
        small
        kind="quiet"
        icon={Navigation}
        style={{ flex: 1 }}
        label={t('job.navigate')}
        onPress={() => navigateTo(at, label)}
      />
      {phone && (
        <Button
          small
          kind="quiet"
          icon={Phone}
          style={{ flex: 1 }}
          label={call}
          onPress={() => void Linking.openURL(`tel:+${phone}`)}
        />
      )}
    </Row>
  );
}

/** Four boxes over one real text field, so the keyboard, paste and screen readers all work normally. */
function Pin({ drop, jobId }: { drop: Drop; jobId: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const key = ['jobs', jobId];
  const [pin, setPin] = useState('');
  const [idSeen, setIdSeen] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const confirm = useAct(
    () => api('POST', `/v1/rider/drops/${drop.orderId}/confirm`, riderJob, { pin, idChecked: idSeen }),
    MONEY,
    (next) => client.setQueryData(key, next),
  );
  return (
    <Card>
      <Text v="h3">{t('job.pin')}</Text>
      <Text v="small">{t('job.pinNote')}</Text>
      <Pressable accessible={false} onPress={() => input.current?.focus()}>
        <Row gap={10}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: 58,
                borderRadius: 12,
                borderWidth: 2,
                borderColor: confirm.error ? colors.red : pin.length > i ? colors.charcoal : colors.line,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text v="h2">{pin[i] ?? ''}</Text>
            </View>
          ))}
        </Row>
        <TextInput
          ref={input}
          accessibilityLabel={t('job.pin')}
          value={pin}
          onChangeText={(v) => {
            confirm.reset();
            setPin(v.replace(/\D/g, '').slice(0, 4));
          }}
          keyboardType="number-pad"
          maxLength={4}
          caretHidden
          style={{ position: 'absolute', inset: 0, opacity: 0.02, fontFamily: font.regular, fontSize: 16 }}
        />
      </Pressable>
      {drop.idAge && (
        <Choice
          many
          label={t('hand.id', { age: drop.idAge })}
          note={t('hand.idNote')}
          on={idSeen}
          onPress={() => setIdSeen(!idSeen)}
        />
      )}
      {confirm.error && <ErrorText>{message(confirm.error)}</ErrorText>}
      <Button
        kind="green"
        label={drop.collectCash > 0 ? t('job.confirmCash') : t('job.confirm')}
        disabled={pin.length < 4 || (drop.idAge !== null && !idSeen)}
        busy={confirm.isPending}
        onPress={() => confirm.mutate()}
      />
      <Button
        small
        kind="quiet"
        label={t('job.noPin')}
        onPress={() =>
          router.push({
            pathname: '/proof/[id]',
            params: { id: drop.orderId, job: jobId, ...(drop.idAge && { age: String(drop.idAge) }) },
          })
        }
      />
    </Card>
  );
}

function Done({ job, home }: { job: RiderJob; home: () => void }) {
  const delivered = job.drops.filter((d) => d.status === 'delivered');
  const cash = delivered.reduce((sum, d) => sum + d.collectCash, 0);
  const minutes =
    job.startedAt && job.finishedAt
      ? Math.max(1, Math.round((Date.parse(job.finishedAt) - Date.parse(job.startedAt)) / 60_000))
      : null;
  return (
    <Screen top={64} footer={<Button kind="green" label={t('job.home')} onPress={home} />}>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 100,
            height: 100,
            borderRadius: 50,
            backgroundColor: colors.green,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Check size={52} color={colors.white} strokeWidth={3} />
        </View>
        <Text v="h1" center>
          {t(job.status === 'cancelled' ? 'job.cancelled' : 'job.done')}
        </Text>
        <Text center>
          {t('job.earned', { amount: formatMoney(job.earnings) })}{' '}
          {cash > 0 && t('job.cashAdded', { amount: formatMoney(cash) })}
        </Text>
      </View>
      <Card>
        <Line label={t('job.dropsDone')} value={t('job.of', { n: delivered.length, of: job.drops.length })} />
        <Line label={t('job.distance')} value={`${job.distanceKm.toFixed(1)} km`} />
        {minutes !== null && <Line label={t('job.time')} value={t('ago.min', { n: minutes })} />}
      </Card>
      {job.earningLines.length > 0 && (
        <Card>
          <Text v="h3">{t('job.how')}</Text>
          {job.earningLines.map((l, i) => (
            <Line key={i} label={l.label} value={formatMoney(l.amount)} />
          ))}
        </Card>
      )}
      {cash > 0 && <Tip tint={colors.orangeTint}>{t('job.handIn')}</Tip>}
    </Screen>
  );
}

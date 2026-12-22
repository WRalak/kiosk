import { formatKsh, paymentStatusResponse } from '@kiosk/shared';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { View } from 'react-native';
import { TotalRow } from '@/components/quote';
import { Bone, Loaded } from '@/components/states';
import { Button, Card, colors, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useOrder, useStore } from '@/lib/data';
import { useRoleQuery } from '@/lib/query';
import { clock, dayName } from '@/lib/time';

export default function Paid() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const order = useOrder(id);
  const store = useStore(order.data?.business.id).data;
  const payment = useRoleQuery(
    ['payment', id],
    () => api('GET', `/v1/payments/${id}/status`, paymentStatusResponse),
    // The receipt number can arrive a moment after the confirmation.
    { refetchInterval: (q) => (q.state.data?.receipt || q.state.dataUpdateCount > 10 ? false : 3_000) },
  );
  const track = { pathname: '/customer/track/[id]', params: { id } } as const;
  if (payment.data && payment.data.paymentStatus !== 'paid') return <Redirect href={track} />;
  return (
    <Screen footer={<Button kind="orange" label={t('paid.track')} onPress={() => router.replace(track)} />}>
      <Loaded query={payment} bones={<Bone height={300} round={24} />}>
        {(p) => (
          <View style={{ alignItems: 'center', gap: 14, paddingTop: 70, paddingHorizontal: 8 }}>
            <View
              style={{
                width: 104,
                height: 104,
                borderRadius: 52,
                backgroundColor: colors.green,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Check size={52} color={colors.white} strokeWidth={3} />
            </View>
            <Text v="h1" center>
              {t('paid.title')}
            </Text>
            <Text center>
              {p.receipt
                ? t('paid.receipt', { receipt: p.receipt, amount: formatKsh(p.amount) })
                : t('paid.noReceipt', { amount: formatKsh(p.amount) })}
            </Text>
          </View>
        )}
      </Loaded>
      {order.data && (
        <Card>
          <TotalRow label={t('paid.order')} value={`#${order.data.number}`} />
          <TotalRow label={t('paid.business')} value={order.data.business.name} />
          {order.data.scheduledFor ? (
            <TotalRow
              label={t('paid.arrives')}
              value={`${dayName(order.data.scheduledFor)}, ${clock(order.data.scheduledFor)}`}
            />
          ) : (
            store &&
            order.data.address && (
              <TotalRow label={t('paid.arrives')} value={t('common.minutes', store.minutes)} />
            )
          )}
        </Card>
      )}
    </Screen>
  );
}

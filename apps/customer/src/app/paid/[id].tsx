import { formatMoney } from '@kiosk/utilities';
import { paymentStatusResponse } from '@kiosk/validation';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check } from '@kiosk/ui/icons';
import { View } from 'react-native';

import { Bone, Loaded } from '@kiosk/ui/states';
import { Button, Card, colors, Line, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useOrder, useStore } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';
import { clock, dayName } from '@kiosk/utilities/time';

export default function Paid() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const order = useOrder(id);
  const store = useStore(order.data?.business.id).data;
  const payment = useLoad(
    ['payment', id],
    () => api('GET', `/v1/payments/${id}/status`, paymentStatusResponse),
    // The receipt number can arrive a moment after the confirmation.
    { refetchInterval: (q) => (q.state.data?.receipt || q.state.dataUpdateCount > 10 ? false : 3_000) },
  );
  const track = { pathname: '/track/[id]', params: { id } } as const;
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
                ? t('paid.receipt', {
                    method: t(`pay.method.${p.paymentMethod}`),
                    receipt: p.receipt,
                    amount: formatMoney(p.amount),
                  })
                : t('paid.noReceipt', {
                    method: t(`pay.method.${p.paymentMethod}`),
                    amount: formatMoney(p.amount),
                  })}
            </Text>
          </View>
        )}
      </Loaded>
      {order.data && (
        <Card>
          <Line label={t('paid.order')} value={`#${order.data.number}`} />
          <Line label={t('paid.business')} value={order.data.business.name} />
          {order.data.scheduledFor ? (
            <Line
              label={t('paid.arrives')}
              value={`${dayName(order.data.scheduledFor)}, ${clock(order.data.scheduledFor)}`}
            />
          ) : (
            store &&
            order.data.address && (
              <Line label={t('paid.arrives')} value={t('common.minutes', store.minutes)} />
            )
          )}
        </Card>
      )}
    </Screen>
  );
}

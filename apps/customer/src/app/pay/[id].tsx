import { MPESA_WAIT_SECONDS, PROMPT_METHODS, type PaymentMethod } from '@kiosk/shared-types';
import { formatMoney, formatPhone } from '@kiosk/utilities';
import { paymentStatusResponse, type PaymentStatusResponse } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { CircleAlert, Phone } from '@kiosk/ui/icons';
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Bone, Loaded, message } from '@kiosk/ui/states';
import { Bar, Button, Card, colors, ErrorText, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { useSession } from '@kiosk/authentication';

const WAIT = MPESA_WAIT_SECONDS * 1000;

export default function Pay() {
  const {
    id,
    phone: chosen,
    method: picked,
  } = useLocalSearchParams<{
    id: string;
    phone?: string;
    method?: PaymentMethod;
  }>();
  const router = useRouter();
  const client = useQueryClient();
  const me = useSession((s) => s.me);
  const phone = chosen || me?.phone || '';
  const key = ['payment', id];
  const [now, setNow] = useState(() => Date.now());
  const payment = useLoad(
    ['payment', id],
    () => api('GET', `/v1/payments/${id}/status`, paymentStatusResponse),
    {
      staleTime: 0,
      refetchInterval: (query) => {
        const waiting = query.state.data?.waitUntil;
        if (query.state.data?.paymentStatus !== 'processing') return false;
        // Every 3 seconds while the prompt is live, then slowly in case M-Pesa is late.
        return waiting && Date.parse(waiting) + 5_000 > Date.now() ? 3_000 : 10_000;
      },
    },
  );
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const data = payment.data;
  const method = picked ?? data?.paymentMethod;
  const byPhone = method === undefined || (PROMPT_METHODS as readonly string[]).includes(method);
  const named = method ? t(`pay.method.${method}`) : '';

  const settle = {
    onSuccess: (data: PaymentStatusResponse) => {
      client.setQueryData(key, data);
      setNow(Date.now());
    },
    // Someone may have paid in the meantime, so look again whatever went wrong.
    onError: () => void client.invalidateQueries({ queryKey: key }),
  };
  const send = useMutation({
    mutationFn: () =>
      api('POST', '/v1/payments/start', paymentStatusResponse, {
        orderId: id,
        ...(method && { method }),
        ...(byPhone && { phone }),
      }),
    ...settle,
  });
  const cash = useMutation({
    mutationFn: () => api('POST', `/v1/payments/${id}/cash`, paymentStatusResponse),
    ...settle,
  });
  const simulate = useMutation({
    mutationFn: (outcome: 'paid' | 'wrong_pin') =>
      api('POST', `/v1/payments/${id}/simulate`, paymentStatusResponse, { outcome }),
    ...settle,
  });

  // "Paid" comes only from the server, never from anything that happened on this screen.
  if (data?.paymentStatus === 'paid') return <Redirect href={{ pathname: '/paid/[id]', params: { id } }} />;
  if (data?.paymentMethod === 'cash') return <Redirect href={{ pathname: '/track/[id]', params: { id } }} />;

  const waiting = data?.paymentStatus === 'processing';
  // Clamped, because the phone's clock may not agree with the server's.
  const left = data?.waitUntil ? Math.min(WAIT, Math.max(0, Date.parse(data.waitUntil) - now)) : 0;
  const seconds = Math.ceil(left / 1000);
  const error = send.error ?? cash.error ?? simulate.error;

  return (
    <Screen
      title={t('pay.title')}
      onBack={() => router.replace({ pathname: '/track/[id]', params: { id } })}
      footer={
        data && (
          <>
            {seconds === 0 && (
              <Button
                kind="green"
                label={t('pay.retry')}
                busy={send.isPending}
                onPress={() => send.mutate()}
              />
            )}
            {data.cashAllowed && (
              <Button
                kind="outline"
                label={t('pay.cash')}
                busy={cash.isPending}
                onPress={() => cash.mutate()}
              />
            )}
          </>
        )
      }
    >
      <Loaded query={payment} bones={<Bone height={260} round={24} />}>
        {(p) => (
          <>
            <View style={{ alignItems: 'center', gap: 14, paddingTop: 40, paddingHorizontal: 8 }}>
              <View
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: 32,
                  backgroundColor: waiting ? colors.greenTint : colors.redTint,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {waiting ? (
                  <Phone size={44} color={colors.green} />
                ) : (
                  <CircleAlert size={44} color={colors.red} />
                )}
              </View>
              <Text v="h1" center style={{ fontSize: 24, lineHeight: 28 }}>
                {t(waiting ? 'pay.check' : 'pay.failed')}
              </Text>
              <Text center accessibilityLiveRegion="polite">
                {waiting
                  ? p.checkoutUrl
                    ? t('pay.finishPage', { amount: formatMoney(p.amount) })
                    : t('pay.enterPin', {
                        method: named,
                        phone: formatPhone(phone),
                        amount: formatMoney(p.amount),
                      })
                  : (p.message ?? t('pay.notStarted'))}
              </Text>
            </View>
            {waiting && p.checkoutUrl && (
              <Button
                kind="green"
                label={t('pay.openPage')}
                onPress={() => void Linking.openURL(p.checkoutUrl!)}
              />
            )}
            {waiting && (
              <>
                <Bar fraction={left / WAIT} />
                <Text v="small">
                  {seconds > 0
                    ? t('pay.waiting', {
                        method: named,
                        time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
                      })
                    : t('pay.stillWaiting', { method: named })}
                </Text>
              </>
            )}
            {error && <ErrorText>{message(error)}</ErrorText>}
            {/* The server marks a payment as simulated; real payments never show this. */}
            {waiting && p.simulated && (
              <Card tint={colors.sand}>
                <Text v="small">
                  <Text v="small" bold color={colors.charcoal}>
                    {t('pay.test')}
                  </Text>{' '}
                  {t('pay.testBody')}
                </Text>
                <Row>
                  <Button
                    small
                    kind="green"
                    style={{ flex: 1 }}
                    label={t('pay.testPaid')}
                    disabled={simulate.isPending}
                    onPress={() => simulate.mutate('paid')}
                  />
                  <Button
                    small
                    kind="quiet"
                    style={{ flex: 1 }}
                    label={t('pay.testWrong')}
                    disabled={simulate.isPending}
                    onPress={() => simulate.mutate('wrong_pin')}
                  />
                </Row>
              </Card>
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

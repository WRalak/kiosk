import { here } from '@kiosk/shared-types';
import { formatMoney, moneyText, parseMoney } from '@kiosk/utilities';
import { cashInResponse } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { CircleCheck } from '@kiosk/ui/icons';
import { useEffect, useState } from 'react';
import { message, Notice } from '@kiosk/ui/states';
import { Button, Card, colors, ErrorText, Field, Line, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { useAct } from '@kiosk/api-client/query';
import { useEarnings } from '@/lib/work';

/** Sends collected cash to KIOSK by M-Pesa. It counts only once M-Pesa confirms it to the server. */
export default function CashIn() {
  const router = useRouter();
  const earnings = useEarnings();
  const held = earnings.data?.cashHeld ?? 0;
  const [typed, setTyped] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null);
  const amount = parseMoney(typed ?? moneyText(held)) ?? Number.NaN;
  const start = useAct(
    () => api('POST', '/v1/rider/cash-in', cashInResponse, { amount }),
    ['earnings'],
    (r) => setId(r.id),
  );
  const status = useLoad(['cash-in', id], () => api('GET', `/v1/rider/cash-in/${id}`, cashInResponse), {
    enabled: id !== null,
    refetchInterval: (q) => (q.state.data && q.state.data.status !== 'pending' ? false : 3_000),
  });
  const simulate = useAct(
    () => api('POST', `/v1/rider/cash-in/${id}/simulate`, cashInResponse),
    ['cash-in', 'earnings', 'rider'],
  );
  const now = status.data ?? start.data;
  const { refetch } = earnings;
  const settled = now?.status === 'confirmed';
  useEffect(() => {
    if (settled) void refetch();
  }, [settled, refetch]);
  if (id && settled)
    return (
      <Screen title={t('cash.title')}>
        <Notice
          icon={CircleCheck}
          title={t('cash.done')}
          body={t('cash.doneBody', { amount: formatMoney(now.amount) })}
          action={{ label: t('common.back'), go: () => router.back() }}
        />
      </Screen>
    );
  const waiting = id !== null && now?.status === 'pending';
  const failed = id !== null && (now?.status === 'failed' || now?.status === 'expired');
  return (
    <Screen
      title={t('cash.title')}
      footer={
        <>
          {start.error && <ErrorText>{message(start.error)}</ErrorText>}
          <Button
            kind="green"
            label={t('cash.button', { amount: Number.isInteger(amount) ? formatMoney(amount) : '…' })}
            disabled={!Number.isInteger(amount) || amount < 1 || amount > held || waiting}
            busy={start.isPending}
            onPress={() => start.mutate()}
          />
        </>
      }
    >
      <Card>
        <Line total label={t('earn.holding')} value={formatMoney(held)} />
      </Card>
      <Text>{t('cash.body')}</Text>
      <Field
        label={t('cash.amount', { currency: here().currency.label })}
        value={typed ?? moneyText(held)}
        onChangeText={setTyped}
        editable={!waiting}
        keyboardType="number-pad"
        maxLength={6}
        error={amount > held ? t('cash.tooMuch') : undefined}
      />
      {waiting && (
        <Card tint={colors.greenTint}>
          <Text v="strong">{t('pay.check')}</Text>
          <Text v="small" color={colors.charcoal}>
            {t('cash.waiting')}
          </Text>
        </Card>
      )}
      {failed && <ErrorText>{t('cash.failed')}</ErrorText>}
      {waiting && now?.simulated && (
        <Card tint={colors.sand}>
          <Text v="small">{`${t('pay.test')} ${t('pay.testBody')}`}</Text>
          <Button
            small
            kind="green"
            label={t('pay.testPaid')}
            busy={simulate.isPending}
            onPress={() => simulate.mutate()}
          />
        </Card>
      )}
    </Screen>
  );
}

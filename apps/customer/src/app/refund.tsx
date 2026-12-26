import { zodResolver } from '@hookform/resolvers/zod';
import { formatMoney } from '@kiosk/utilities';
import { okResponse, refundsResponse } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { message } from '@kiosk/ui/states';
import { Badge, Button, Card, colors, ErrorText, Field, Row, Screen, Text } from '@kiosk/ui';
import { t, type Key } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useOrders } from '@/lib/data';
import { useLoad } from '@kiosk/api-client/query';
import { dayName } from '@kiosk/utilities/time';
import { useSession } from '@kiosk/authentication';

const form = z.object({
  number: z.string(),
  amount: z.string().regex(/^([1-9]\d{0,6})?$/, t('refund.amountInvalid')),
  reason: z.string().trim().min(5, t('refund.reasonShort')).max(500),
});
type Form = z.infer<typeof form>;
const STATUS: Record<string, [Key, 'green' | 'orange' | 'sand']> = {
  requested: ['refund.requested', 'orange'],
  approved: ['refund.approved', 'green'],
  declined: ['refund.declined', 'sand'],
  paid: ['refund.paid', 'green'],
};
const plain = (number: string) => number.trim().replace(/^#/, '').toUpperCase();

export default function Refunds() {
  const router = useRouter();
  const { number } = useLocalSearchParams<{ number?: string }>();
  const signedIn = useSession((s) => s.signedIn);
  const client = useQueryClient();
  const key = ['refunds'];
  const refunds = useLoad(['refunds'], () => api('GET', '/v1/customer/refunds', refundsResponse), {
    enabled: signedIn,
  });
  const [active, past] = [useOrders('active'), useOrders('past')];
  const orders = [...(active.data?.orders ?? []), ...(past.data?.orders ?? [])];
  const [sent, setSent] = useState(false);
  const { control, handleSubmit, setError, reset } = useForm<Form>({
    resolver: zodResolver(form),
    defaultValues: { number: number ?? '', amount: '', reason: '' },
  });
  const send = useMutation({
    mutationFn: (body: { orderId: string; amount?: number; reason: string }) =>
      api('POST', '/v1/customer/refunds', okResponse, body),
    onSuccess: () => {
      setSent(true);
      reset({ number: '', amount: '', reason: '' });
      void client.invalidateQueries({ queryKey: key });
    },
  });
  if (!signedIn) return <Redirect href="/account" />;

  const submit = handleSubmit((v) => {
    setSent(false);
    const order = orders.find((o) => o.number === plain(v.number));
    if (!order) return setError('number', { message: t('refund.unknown') });
    send.mutate({
      orderId: order.id,
      reason: v.reason,
      ...(v.amount && { amount: Number(v.amount) }),
    });
  });
  const input = (name: keyof Form, props: Partial<Parameters<typeof Field>[0]>) => (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          label={t(`refund.${name}`)}
          value={field.value}
          onChangeText={(v) => {
            setSent(false);
            field.onChange(v);
          }}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          {...props}
        />
      )}
    />
  );
  return (
    <Screen
      title={t('refund.title')}
      footer={
        <Button
          label={t('refund.send')}
          busy={send.isPending}
          disabled={active.isPending || past.isPending}
          onPress={submit}
        />
      }
    >
      {refunds.data?.refunds.map((r) => {
        const [label, tone] = STATUS[r.status] ?? STATUS.requested!;
        return (
          <Card
            key={r.id}
            onPress={
              r.orderId
                ? () => router.push({ pathname: '/track/[id]', params: { id: r.orderId! } })
                : undefined
            }
          >
            <Row>
              <View style={{ flex: 1 }}>
                <Text v="strong">
                  {[r.amount !== null && formatMoney(r.amount), `#${r.orderNumber}`]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text v="small">{`${r.reason} · ${dayName(r.at)}`}</Text>
              </View>
              <Badge label={t(label)} tone={tone} />
            </Row>
          </Card>
        );
      })}
      <Text v="h3">{t('refund.report')}</Text>
      {input('number', { placeholder: 'K-2051', autoCapitalize: 'characters', maxLength: 12 })}
      {input('amount', { keyboardType: 'number-pad', placeholder: 'KSh', maxLength: 7 })}
      {input('reason', {
        placeholder: t('refund.reasonHint'),
        multiline: true,
        maxLength: 500,
        style: { paddingVertical: 14 },
      })}
      {send.error && <ErrorText>{message(send.error)}</ErrorText>}
      {sent && (
        <Card tint={colors.greenTint}>
          <Text v="small" color={colors.greenDark} accessibilityLiveRegion="polite">
            {t('refund.sent')}
          </Text>
        </Card>
      )}
    </Screen>
  );
}

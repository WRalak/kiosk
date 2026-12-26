import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { Card, colors, Divider, Line, Screen, Text } from '@kiosk/ui';
import { Logo } from '@kiosk/ui/logo';
import { Bones, Loaded } from '@kiosk/ui/states';
import { formatMoney } from '@kiosk/utilities';
import { clock, dayName } from '@kiosk/utilities/time';
import { receiptResponse } from '@kiosk/validation';
import { useLocalSearchParams } from 'expo-router';
import { AmountRows } from '@/components/quote';
import { t, type Key } from '@/i18n';

const when = (at: string) => `${dayName(at)}, ${clock(at)}`;

/** What was bought and what was paid, as the server has it. It says "paid" only when the payment is confirmed. */
export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useLoad(['orders', id, 'receipt'], () =>
    api('GET', `/v1/customer/orders/${id}/receipt`, receiptResponse),
  );
  return (
    <Screen title={t('receipt.title')} refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}>
      <Loaded query={query} bones={<Bones of="row" count={4} />}>
        {(r) => (
          <Card gap={10}>
            <Logo size={36} />
            <Text v="h2">{r.business.name}</Text>
            <Text v="small">{`${r.business.estate} · #${r.number}`}</Text>
            <Line label={t('receipt.placed')} value={when(r.placedAt)} />
            {r.finishedAt && <Line label={t('receipt.finished')} value={when(r.finishedAt)} />}
            <Divider />
            {r.items.map((i, n) => (
              <Line key={n} label={`${i.qty} × ${i.name}`} value={formatMoney(i.total)} />
            ))}
            <Divider />
            <AmountRows of={r} />
            <Line total label={t('basket.total')} value={formatMoney(r.total)} />
            {r.missing.map((m, n) => (
              <Line
                key={n}
                label={
                  m.instead
                    ? t('receipt.instead', { n: m.qty, name: m.name, other: m.instead })
                    : t('receipt.missing', { n: m.qty, name: m.name })
                }
                value={`− ${formatMoney(m.off)}`}
              />
            ))}
            {r.missing.length > 0 && (
              <Line
                total
                label={t('receipt.after')}
                value={formatMoney(r.missing.reduce((n, m) => n - m.off, r.total))}
              />
            )}
            <Card tint={r.paid.status === 'not_paid' ? colors.orangeTint : colors.greenTint} pad={12} gap={4}>
              <Text v="strong">{t(`receipt.${r.paid.status}`)}</Text>
              <Text v="small" color={colors.charcoal}>
                {[t(`pay.method.${r.paid.method}` as Key), r.paid.receipt, r.paid.at && when(r.paid.at)]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Card>
            {r.refunds.map((f, n) => (
              <Line
                key={n}
                label={`${t('receipt.refund')} · ${t(`refund.${f.status}` as Key)}`}
                value={formatMoney(f.amount)}
              />
            ))}
          </Card>
        )}
      </Loaded>
    </Screen>
  );
}

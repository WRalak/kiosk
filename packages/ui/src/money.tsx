import type { ReactNode } from 'react';
import { formatMoney } from '@kiosk/utilities';
import type { BusinessStatement, PayoutView } from '@kiosk/validation';
import { View } from 'react-native';
import { t } from './i18n';
import { clock, dayName } from '@kiosk/utilities/time';
import { Badge, Card, Divider, Line, Row, Text, type Tone } from '.';

export const signed = (n: number) => (n < 0 ? `− ${formatMoney(-n)}` : formatMoney(n));
const TONES: Record<PayoutView['status'], Tone> = {
  waiting: 'yellow',
  sending: 'orange',
  unknown: 'orange',
  failed: 'red',
  paid: 'green',
  cancelled: 'sand',
};

/** The whole calculation, one line per step, so nobody has to ask how an amount was reached. */
export function StatementLines({ of: s, pct }: { of: BusinessStatement; pct?: number | undefined }) {
  const less = (label: string, amount: number) =>
    amount > 0 && <Line label={label} value={`− ${formatMoney(amount)}`} />;
  const plus = (label: string, amount: number) =>
    amount > 0 && <Line label={label} value={`+ ${formatMoney(amount)}`} />;
  return (
    <>
      <Line label={t('sales.products', { n: s.orders })} value={formatMoney(s.productSales)} />
      {less(t('sales.discounts'), s.discounts)}
      {s.discounts > 0 && <Line label={t('sales.commissionable')} value={formatMoney(s.commissionable)} />}
      {less(pct === undefined ? t('sales.commission') : t('sales.commissionPct', { pct }), s.commission)}
      {plus(t('sales.deliveryKept'), s.deliveryKept)}
      {less(t('sales.refunds'), s.refunds)}
      {plus(t('sales.commissionBack'), s.commissionReturned)}
      {less(t('sales.cashKept'), s.cashKept)}
      {less(t('sales.charges'), s.charges)}
      {s.corrections !== 0 && <Line label={t('sales.corrections')} value={signed(s.corrections)} />}
      <Divider />
      <Line total label={t('sales.net')} value={signed(s.net)} />
    </>
  );
}

export function PayoutCard({ payout: p, children }: { payout: PayoutView; children?: ReactNode }) {
  const when = p.paidAt ?? p.periodTo;
  return (
    <Card>
      <Row>
        <View style={{ flex: 1 }}>
          <Text v="strong">{formatMoney(p.net)}</Text>
          <Text v="tiny">{`${dayName(when)} ${clock(when)} · ${p.destination}`}</Text>
        </View>
        <Badge label={t(`payout.${p.status}`)} tone={TONES[p.status]} />
      </Row>
      {p.deductions > 0 && (
        <Text v="small">
          {t('payout.lessCash', { gross: formatMoney(p.gross), cash: formatMoney(p.deductions) })}
        </Text>
      )}
      {p.reference && <Text v="small">{t('payout.reference', { ref: p.reference })}</Text>}
      {children}
    </Card>
  );
}

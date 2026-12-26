import { formatMoney } from '@kiosk/utilities';
import { payoutOrders } from '@kiosk/validation';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { PayoutCard, signed, StatementLines } from '@kiosk/ui/money';
import { Bones, Loaded } from '@kiosk/ui/states';
import { Button, Card, Line, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { clock, dayName } from '@kiosk/utilities/time';

export default function Payout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const payout = useLoad(['payouts', id], () => api('GET', `/v1/business/settlements/${id}`, payoutOrders));
  return (
    <Screen title={t('payout.title')}>
      <Loaded query={payout} bones={<Bones of="row" count={4} />}>
        {(d) => (
          <>
            <PayoutCard payout={d.payout} />
            <Card>
              <Text v="h3">{t('payout.how')}</Text>
              <StatementLines of={d.statement} />
            </Card>
            <Text v="h3">{t('payout.orders', { n: d.orders.length })}</Text>
            {d.orders.map((o) => (
              <Card key={o.id} gap={4}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <Text v="strong">#{o.number}</Text>
                    <Text v="tiny">{`${dayName(o.at)} ${clock(o.at)}`}</Text>
                  </View>
                  <Text v="strong">{signed(o.net)}</Text>
                </Row>
                <Line label={t('sales.sales')} value={formatMoney(o.sales)} />
                {o.discount > 0 && (
                  <Line label={t('sales.discounts')} value={`− ${formatMoney(o.discount)}`} />
                )}
                <Line
                  label={t('sales.commissionPct', { pct: o.commissionPct })}
                  value={`− ${formatMoney(o.commission)}`}
                />
                {o.delivery > 0 && (
                  <Line label={t('sales.deliveryKept')} value={`+ ${formatMoney(o.delivery)}`} />
                )}
              </Card>
            ))}
            <Button
              kind="quiet"
              label={t('payout.dispute')}
              onPress={() => router.push({ pathname: '/report', params: { category: 'payout' } })}
            />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

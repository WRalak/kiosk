import { formatMoney, formatPhone } from '@kiosk/utilities';
import { riderEarnings } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { DayBars } from '@kiosk/ui/chart';
import { PayoutCard } from '@kiosk/ui/money';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import {
  Button,
  Card,
  colors,
  Confirm,
  Divider,
  ErrorText,
  Hero,
  Line,
  Row,
  Screen,
  Stat,
  Text,
} from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import { useEarnings } from '@/lib/work';
import { useSession } from '@kiosk/authentication';

export default function Earnings() {
  const router = useRouter();
  const client = useQueryClient();
  const key = ['earnings'];
  const phone = formatPhone(useSession((s) => s.me?.phone) ?? '');
  const earnings = useEarnings();
  const [asking, setAsking] = useState(false);
  const withdraw = useAct(
    () => api('POST', '/v1/rider/payouts', riderEarnings),
    ['earnings'],
    (next) => {
      client.setQueryData(key, next);
      setAsking(false);
    },
  );
  return (
    <Screen
      top={0}
      dark={earnings.data !== undefined}
      refresh={{ busy: earnings.isRefetching && !earnings.isPending, go: () => void earnings.refetch() }}
    >
      <Loaded
        query={earnings}
        bones={
          <View style={{ paddingTop: 18, gap: 12 }}>
            <Bones of="row" count={5} />
          </View>
        }
      >
        {(e) => (
          <>
            <Hero>
              <Text v="h2" color={colors.white}>
                {t('tab.earnings')}
              </Text>
              <View>
                <Text v="small" color={colors.line}>
                  {t('period.today')}
                </Text>
                <Text v="display" color={colors.yellow}>
                  {formatMoney(e.today)}
                </Text>
                <Text v="small" color={colors.line}>
                  {e.deliveriesToday === 1 ? t('earn.one') : t('earn.many', { n: e.deliveriesToday })}
                </Text>
              </View>
            </Hero>
            <Card>
              <Row>
                <Text v="h3" style={{ flex: 1 }}>
                  {t('period.week')}
                </Text>
                <Text v="name">{formatMoney(e.week)}</Text>
              </Row>
              <DayBars days={e.chart} color={colors.green} rest="#CFE8D9" />
            </Card>
            <Row style={{ alignItems: 'stretch' }}>
              <Stat label={t('period.month')} value={formatMoney(e.month)} />
              <Stat label={t('earn.weekDrops')} value={String(e.deliveriesWeek)} />
              <Stat label={t('earn.bonuses')} value={formatMoney(e.bonusesWeek)} />
            </Row>
            <Card>
              <Text v="h3">{t('earn.available')}</Text>
              <Line label={t('earn.owed')} value={formatMoney(Math.max(0, e.owed))} />
              {e.cashHeld > 0 && <Line label={t('earn.lessCash')} value={`− ${formatMoney(e.cashHeld)}`} />}
              <Divider />
              <Line total label={t('earn.toYou')} value={formatMoney(e.available)} />
              {e.onItsWay > 0 && <Line label={t('sales.onItsWay')} value={formatMoney(e.onItsWay)} />}
              <Text v="small">{t('earn.when', { time: e.payoutTime, phone })}</Text>
              <Button
                small
                kind="green"
                label={t('earn.withdraw')}
                disabled={e.available < e.minimumPayout || e.available <= 0}
                onPress={() => {
                  withdraw.reset();
                  setAsking(true);
                }}
              />
              {e.available < e.minimumPayout && (
                <Text v="tiny">{t('earn.minimum', { amount: formatMoney(e.minimumPayout) })}</Text>
              )}
            </Card>
            <Card>
              <Text v="h3">{t('earn.cash')}</Text>
              <Line label={t('earn.holding')} value={formatMoney(e.cashHeld)} />
              <Line label={t('earn.collected')} value={formatMoney(e.cashCollectedWeek)} />
              <Text v="small">{t('earn.cashNote')}</Text>
              {e.cashHeld > 0 && (
                <Button small kind="outline" label={t('cash.send')} onPress={() => router.push('/cash')} />
              )}
            </Card>
            <Text v="h3">{t('earn.payouts')}</Text>
            {e.payouts.length ? (
              e.payouts.map((p) => <PayoutCard key={p.id} payout={p} />)
            ) : (
              <Text>{t('earn.noPayouts')}</Text>
            )}
            <Confirm
              open={asking}
              danger={false}
              title={t('earn.withdrawTitle', { amount: formatMoney(e.available) })}
              body={t('earn.withdrawBody', { phone })}
              yes={t('earn.withdraw')}
              busy={withdraw.isPending}
              onYes={() => withdraw.mutate()}
              onClose={() => setAsking(false)}
            />
            {withdraw.error && <ErrorText>{message(withdraw.error)}</ErrorText>}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

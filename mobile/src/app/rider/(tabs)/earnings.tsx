import { formatKsh, formatPhone } from '@kiosk/utilities';
import { riderEarnings } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { DayBars } from '@/components/chart';
import { PayoutCard } from '@/components/money';
import { Bones, Loaded, message } from '@/components/states';
import {
  Button,
  Card,
  colors,
  Confirm,
  Divider,
  ErrorText,
  Line,
  Row,
  Screen,
  Stat,
  Text,
} from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useRoleKey } from '@/lib/query';
import { useAct, useEarnings } from '@/lib/work';
import { useSession } from '@/stores/session';

export default function Earnings() {
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey()('earnings');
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
      top={18}
      refresh={{ busy: earnings.isRefetching && !earnings.isPending, go: () => void earnings.refetch() }}
    >
      <Text v="h1">{t('tab.earnings')}</Text>
      <Loaded query={earnings} bones={<Bones of="row" count={5} />}>
        {(e) => (
          <>
            <Card tint={colors.green} gap={4}>
              <Text v="small" color={colors.white}>
                {t('period.today')}
              </Text>
              <Text v="display" color={colors.white}>
                {formatKsh(e.today)}
              </Text>
              <Text v="small" color={colors.white}>
                {e.deliveriesToday === 1 ? t('earn.one') : t('earn.many', { n: e.deliveriesToday })}
              </Text>
            </Card>
            <Card>
              <Row>
                <Text v="h3" style={{ flex: 1 }}>
                  {t('period.week')}
                </Text>
                <Text v="name">{formatKsh(e.week)}</Text>
              </Row>
              <DayBars days={e.chart} color={colors.green} rest="#CFE8D9" />
            </Card>
            <Row style={{ alignItems: 'stretch' }}>
              <Stat label={t('period.month')} value={formatKsh(e.month)} />
              <Stat label={t('earn.weekDrops')} value={String(e.deliveriesWeek)} />
              <Stat label={t('earn.bonuses')} value={formatKsh(e.bonusesWeek)} />
            </Row>
            <Card>
              <Text v="h3">{t('earn.available')}</Text>
              <Line label={t('earn.owed')} value={formatKsh(Math.max(0, e.owed))} />
              {e.cashHeld > 0 && <Line label={t('earn.lessCash')} value={`− ${formatKsh(e.cashHeld)}`} />}
              <Divider />
              <Line total label={t('earn.toYou')} value={formatKsh(e.available)} />
              {e.onItsWay > 0 && <Line label={t('sales.onItsWay')} value={formatKsh(e.onItsWay)} />}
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
                <Text v="tiny">{t('earn.minimum', { amount: formatKsh(e.minimumPayout) })}</Text>
              )}
            </Card>
            <Card>
              <Text v="h3">{t('earn.cash')}</Text>
              <Line label={t('earn.holding')} value={formatKsh(e.cashHeld)} />
              <Line label={t('earn.collected')} value={formatKsh(e.cashCollectedWeek)} />
              <Text v="small">{t('earn.cashNote')}</Text>
              {e.cashHeld > 0 && (
                <Button
                  small
                  kind="outline"
                  label={t('cash.send')}
                  onPress={() => router.push('/rider/cash')}
                />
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
              title={t('earn.withdrawTitle', { amount: formatKsh(e.available) })}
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

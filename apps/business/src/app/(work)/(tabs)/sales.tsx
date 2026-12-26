import { formatMoney } from '@kiosk/utilities';
import {
  businessFinance,
  businessRefunds,
  businessTransactions,
  payoutsResponse,
  PERIODS,
} from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Calculator, ChevronRight, Download, Smartphone, Undo2, Wallet } from '@kiosk/ui/icons';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { DayBars } from '@kiosk/ui/chart';
import { PayoutCard, signed, StatementLines } from '@kiosk/ui/money';
import { NoAccess } from '@/components/shop-order';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import {
  Badge,
  Button,
  Card,
  Chip,
  Chips,
  colors,
  ErrorText,
  Line,
  Press,
  Row,
  Screen,
  Segments,
  Text,
} from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { ShopState } from '@/components/shop-state';
import { t, type Key } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { shareFile } from '@/lib/share';
import { clock, dayName } from '@kiosk/utilities/time';
import { useAct } from '@kiosk/api-client/query';
import { useCan, useShop } from '@/lib/work';

const TABS = ['overview', 'payouts', 'mpesa', 'refunds'] as const;

export default function Sales() {
  const router = useRouter();
  const shop = useShop();
  const allowed = useCan('sales');
  // In the address, so that More can open the settlements.
  const asked = useLocalSearchParams<{ tab?: string }>().tab;
  const tab = TABS.find((k) => k === asked) ?? 'overview';
  return (
    <Screen top={12}>
      <TabHead title={t('tab.sales')}>
        <ShopState />
      </TabHead>
      {shop.data && !allowed ? (
        <NoAccess />
      ) : (
        <>
          <Button
            small
            kind="yellow"
            icon={Calculator}
            label={t('day.title')}
            onPress={() => router.push('/day')}
          />
          <Segments
            value={tab}
            onChange={(next) => router.setParams({ tab: next })}
            options={TABS.map((key) => ({ key, label: t(`sales.tab.${key}`) }))}
          />
          {tab === 'overview' && <Overview />}
          {tab === 'payouts' && <Payouts />}
          {tab === 'mpesa' && <Payments />}
          {tab === 'refunds' && <Refunds />}
        </>
      )}
    </Screen>
  );
}

function Overview() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('week');
  const finance = useLoad(['finance', period], () =>
    api('GET', `/v1/business/finance?period=${period}`, businessFinance),
  );
  return (
    <>
      <Chips>
        {PERIODS.map((key) => (
          <Chip key={key} label={t(`period.${key}`)} on={period === key} onPress={() => setPeriod(key)} />
        ))}
      </Chips>
      <Loaded query={finance} bones={<Bones of="row" count={4} />}>
        {(f) => (
          <>
            <Card>
              <Text v="small">{t('sales.delivered', { n: f.statement.orders })}</Text>
              <Text v="h1">{formatMoney(f.statement.productSales)}</Text>
              {f.chart.length > 1 && <DayBars days={f.chart} color={colors.yellow} rest={colors.sand} />}
            </Card>
            <Card>
              <Text v="h3">{t('sales.keep')}</Text>
              <StatementLines of={f.statement} pct={f.commissionPct} />
            </Card>
            <Card tint={colors.yellowTint}>
              <Text v="small" color={colors.charcoal}>
                {t('sales.owed')}
              </Text>
              <Text v="h1">{signed(f.owed)}</Text>
              {f.onItsWay > 0 && <Line label={t('sales.onItsWay')} value={formatMoney(f.onItsWay)} />}
              <Line label={t('sales.paidOut')} value={formatMoney(f.paidOut)} />
              <Text v="small" color={colors.charcoal}>
                {t('sales.next', {
                  where: f.destination,
                  day: f.nextPayout.day,
                  time: f.nextPayout.time,
                  min: formatMoney(f.nextPayout.minimum),
                })}
              </Text>
              {f.owed < 0 && <Text v="small">{t('sales.negative')}</Text>}
            </Card>
          </>
        )}
      </Loaded>
    </>
  );
}

function Payouts() {
  const router = useRouter();
  const payouts = useLoad(['payouts'], () => api('GET', '/v1/business/settlements', payoutsResponse));
  const save = useMutation({
    mutationFn: async () => {
      const { filename, csv } = await api(
        'GET',
        '/v1/business/finance/statement',
        z.object({ filename: z.string(), csv: z.string() }),
      );
      await shareFile(filename, csv);
    },
  });
  return (
    <>
      <Button
        small
        kind="quiet"
        icon={Download}
        label={t('sales.statement')}
        busy={save.isPending}
        onPress={() => save.mutate()}
      />
      {save.error && <ErrorText>{message(save.error)}</ErrorText>}
      <Loaded
        query={payouts}
        bones={<Bones of="row" count={3} />}
        isEmpty={(d) => !d.payouts.length}
        empty={<Notice icon={Wallet} title={t('sales.noPayouts')} body={t('sales.noPayoutsBody')} />}
      >
        {(d) =>
          d.payouts.map((p) => (
            <Press key={p.id} accessibilityRole="button" onPress={() => router.push(`/payout/${p.id}`)}>
              <PayoutCard payout={p} />
            </Press>
          ))
        }
      </Loaded>
    </>
  );
}

function Payments() {
  const router = useRouter();
  const payments = useLoad(['transactions'], () =>
    api('GET', '/v1/business/transactions', businessTransactions),
  );
  return (
    <Loaded
      query={payments}
      bones={<Bones of="row" count={4} />}
      isEmpty={(d) => !d.transactions.length}
      empty={<Notice icon={Smartphone} title={t('sales.noPayments')} body={t('sales.noPaymentsBody')} />}
    >
      {(d) =>
        d.transactions.map((p) => (
          // Each payment here is named after its order.
          <Card key={p.id} pad={12} onPress={() => router.push(`/order/${p.id}`)}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text v="strong">
                  {p.receipt ?? t(p.method === 'cash' ? 'sales.cash' : `pay.method.${p.method}`)}
                </Text>
                <Text v="tiny">{`${p.customer} · #${p.order} · ${dayName(p.at)} ${clock(p.at)}`}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text v="strong">{formatMoney(p.amount)}</Text>
                <Badge
                  label={t(`paid.status.${p.status}` as Key)}
                  tone={p.status === 'paid' ? 'green' : p.status === 'failed' ? 'red' : 'sand'}
                />
              </View>
            </Row>
          </Card>
        ))
      }
    </Loaded>
  );
}

function Refunds() {
  const router = useRouter();
  const refunds = useLoad(['refunds'], () => api('GET', '/v1/business/refunds', businessRefunds));
  const say = useAct(
    ({ id, view }: { id: string; view: 'agrees' | 'disagrees' }) =>
      api('POST', `/v1/business/refunds/${id}`, businessRefunds, { view }),
    ['refunds'],
  );
  return (
    <>
      <Text v="small">{t('sales.refundsNote')}</Text>
      {say.error && <ErrorText>{message(say.error)}</ErrorText>}
      <Loaded
        query={refunds}
        bones={<Bones of="row" count={2} />}
        isEmpty={(d) => !d.refunds.length}
        empty={<Notice icon={Undo2} title={t('sales.noRefunds')} />}
      >
        {(d) =>
          d.refunds.map((r) => (
            <Card key={r.id}>
              <Press
                disabled={!r.orderId}
                onPress={() => router.push(`/order/${r.orderId}`)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View style={{ flex: 1 }}>
                  <Text v="strong">{`${formatMoney(r.amount)} · #${r.order}`}</Text>
                  <Text v="tiny">{`${r.customer} · ${dayName(r.at)}`}</Text>
                </View>
                <Badge
                  label={t(`refund.${r.status}` as Key)}
                  tone={r.status === 'requested' ? 'orange' : r.status === 'declined' ? 'sand' : 'green'}
                />
                {r.orderId && <ChevronRight size={18} color={colors.charcoal} />}
              </Press>
              <Text>{r.reason}</Text>
              {r.yourPart > 0 && (
                <Text v="small" color={colors.orangeText}>
                  {t('sales.yourPart', { amount: formatMoney(r.yourPart) })}
                </Text>
              )}
              {r.status === 'requested' && (
                <Row>
                  {(['agrees', 'disagrees'] as const).map((view) => (
                    <Button
                      key={view}
                      small
                      style={{ flex: 1 }}
                      kind={r.view === view ? 'dark' : 'quiet'}
                      label={t(`sales.${view}`)}
                      disabled={say.isPending}
                      onPress={() => say.mutate({ id: r.id, view })}
                    />
                  ))}
                </Row>
              )}
            </Card>
          ))
        }
      </Loaded>
    </>
  );
}

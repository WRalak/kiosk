import { formatMoney } from '@kiosk/utilities';
import { riderHistoryResponse } from '@kiosk/validation';
import { History as HistoryIcon } from '@kiosk/ui/icons';
import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { Bones, NoRows, Notice, rowsOf } from '@kiosk/ui/states';
import { Badge, Button, Card, colors, ListScreen, Row, Text } from '@kiosk/ui';
import { TabHead } from '@kiosk/ui/tabs';
import { t, type Key } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { clock, dayName } from '@kiosk/utilities/time';

export default function History() {
  const router = useRouter();
  const history = useLoad(['history'], () => api('GET', '/v1/rider/history', riderHistoryResponse));
  return (
    <ListScreen
      top={12}
      refresh={{ busy: history.isRefetching && !history.isPending, go: () => void history.refetch() }}
      header={<TabHead title={t('tab.history')} />}
      data={rowsOf(history, (d) => d.jobs)}
      row={(job) => {
        const at = job.finishedAt ?? job.startedAt;
        return (
          <Card>
            {job.drops.map((drop) => (
              <Fragment key={drop.orderId}>
                <Row>
                  <Text v="strong" style={{ flex: 1 }}>{`${job.pickup.name} → ${drop.estate}`}</Text>
                  <Badge
                    label={t(`drop.${drop.status}`)}
                    tone={drop.status === 'delivered' ? 'green' : drop.status === 'failed' ? 'red' : 'sand'}
                  />
                </Row>
                <Text v="tiny">
                  {[
                    `#${drop.number}`,
                    at && `${dayName(at)} ${clock(at)}`,
                    drop.failReason
                      ? t(`failed.${drop.failReason}` as Key)
                      : drop.status === 'delivered' &&
                        (drop.collectCash
                          ? t('ride.cashTaken', { amount: formatMoney(drop.collectCash) })
                          : t('track.paidMpesa')),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {drop.status !== 'waiting' && (
                  <Button
                    small
                    kind="quiet"
                    label={t('problem.report')}
                    onPress={() => router.push({ pathname: '/report', params: { order: drop.orderId } })}
                  />
                )}
              </Fragment>
            ))}
            <Text v="name" color={colors.greenDark} style={{ textAlign: 'right' }}>
              {`+ ${formatMoney(job.earnings)}`}
            </Text>
          </Card>
        );
      }}
      empty={
        <NoRows
          query={history}
          bones={<Bones of="row" count={4} />}
          none={<Notice icon={HistoryIcon} title={t('ride.noHistory')} body={t('ride.noHistoryBody')} />}
        />
      }
    />
  );
}

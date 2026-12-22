import { formatKsh, riderHistoryResponse } from '@kiosk/shared';
import { History as HistoryIcon } from 'lucide-react-native';
import { Fragment } from 'react';
import { Bones, Loaded, Notice } from '@/components/states';
import { Badge, Card, colors, Row, Screen, Text } from '@/components/ui';
import { t, type Key } from '@/i18n';
import { api } from '@/lib/api';
import { useRoleQuery } from '@/lib/query';
import { clock, dayName } from '@/lib/time';

export default function History() {
  const history = useRoleQuery(['history'], () => api('GET', '/v1/rider/history', riderHistoryResponse));
  return (
    <Screen
      top={18}
      refresh={{ busy: history.isRefetching && !history.isPending, go: () => void history.refetch() }}
    >
      <Text v="h1">{t('tab.history')}</Text>
      <Loaded
        query={history}
        bones={<Bones of="row" count={4} />}
        isEmpty={(d) => !d.jobs.length}
        empty={<Notice icon={HistoryIcon} title={t('ride.noHistory')} body={t('ride.noHistoryBody')} />}
      >
        {(d) =>
          d.jobs.map((job) => {
            const at = job.finishedAt ?? job.startedAt;
            return (
              <Card key={job.id}>
                {job.drops.map((drop) => (
                  <Fragment key={drop.orderId}>
                    <Row>
                      <Text v="strong" style={{ flex: 1 }}>{`${job.pickup.name} → ${drop.estate}`}</Text>
                      <Badge
                        label={t(`drop.${drop.status}`)}
                        tone={
                          drop.status === 'delivered' ? 'green' : drop.status === 'failed' ? 'red' : 'sand'
                        }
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
                              ? t('ride.cashTaken', { amount: formatKsh(drop.collectCash) })
                              : t('track.paidMpesa')),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </Fragment>
                ))}
                <Text v="name" color={colors.greenDark} style={{ textAlign: 'right' }}>
                  {`+ ${formatKsh(job.earnings)}`}
                </Text>
              </Card>
            );
          })
        }
      </Loaded>
    </Screen>
  );
}

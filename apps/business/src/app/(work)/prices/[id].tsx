import { api } from '@kiosk/api-client';
import { useLoad } from '@kiosk/api-client/query';
import { Badge, Card, colors, Row, Screen, Text } from '@kiosk/ui';
import { Tag } from '@kiosk/ui/icons';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { formatMoney } from '@kiosk/utilities';
import { clock, dayName } from '@kiosk/utilities/time';
import { priceHistory } from '@kiosk/validation';
import { useLocalSearchParams } from 'expo-router';
import { t } from '@/i18n';

/** Every price this product has had, and who changed it. Nobody can edit this list. */
export default function Prices() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useLoad(['prices', id], () => api('GET', `/v1/business/products/${id}/prices`, priceHistory));
  const money = (n: number | null) => (n === null ? t('prices.none') : formatMoney(n));
  return (
    <Screen title={t('prices.title')} refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}>
      <Loaded
        query={query}
        bones={<Bones of="row" count={4} />}
        isEmpty={(d) => !d.changes.length}
        empty={<Notice icon={Tag} title={t('prices.empty')} body={t('prices.emptyBody')} />}
      >
        {(d) =>
          d.changes.map((c) => (
            <Card key={c.id} gap={4}>
              <Row>
                <Text v="strong" style={{ flex: 1 }}>{`${money(c.before)} → ${money(c.after)}`}</Text>
                {c.jump && <Badge label={t('prices.jump')} tone="orange" />}
              </Row>
              <Text v="small" color={colors.charcoal}>{`${c.what} · ${c.by}`}</Text>
              <Text v="tiny">{`${dayName(c.at)}, ${clock(c.at)}`}</Text>
            </Card>
          ))
        }
      </Loaded>
    </Screen>
  );
}

import { api } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { useAct, useLoad } from '@kiosk/api-client/query';
import { NO_ORDER_NEEDED, type DisputeCategory } from '@kiosk/shared-types';
import { Button, Card, Choice, ErrorText, Field, Screen, Text } from '@kiosk/ui';
import { EvidencePick, type Evidence } from '@kiosk/ui/evidence';
import { t } from '@kiosk/ui/i18n';
import { ClipboardCheck } from '@kiosk/ui/icons';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import { formatMoney } from '@kiosk/utilities';
import { dayName } from '@kiosk/utilities/time';
import { disputableResponse, madeResponse } from '@kiosk/validation';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useSession } from '..';

/** Opens a dispute. `?order=` chooses the order already, and `&category=` what it is about. */
export default function Report() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const from = useLocalSearchParams<{ order?: string; category?: DisputeCategory }>();
  const [category, setCategory] = useState<DisputeCategory | null>(from.category ?? null);
  const [order, setOrder] = useState<string | null>(from.order ?? null);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Evidence[]>([]);
  const query = useLoad(
    ['problems', 'orders', from.order ?? ''],
    () => api('GET', `/v1/me/disputes/orders${from.order ? `?order=${from.order}` : ''}`, disputableResponse),
    { enabled: signedIn },
  );
  const send = useAct(
    () =>
      api('POST', '/v1/me/disputes', madeResponse, {
        category,
        ...(order && { orderId: order }),
        message: text.trim(),
        files: photos.map((p) => p.key),
      }),
    ['problems'],
    ({ id }) => router.replace({ pathname: '/problems/[id]', params: { id } }),
  );
  if (!signedIn) return <Redirect href="/" />;
  const ready =
    category && (order || NO_ORDER_NEEDED.includes(category)) && text.trim().length >= 10 && !send.isPending;
  return (
    <Screen
      title={t('problem.report')}
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button
            label={t('support.send')}
            disabled={!ready}
            busy={send.isPending}
            onPress={() => send.mutate()}
          />
        </>
      }
    >
      <Loaded query={query} bones={<Bones of="row" count={5} />}>
        {(d) =>
          from.order && !d.orders.length ? (
            <Notice
              icon={ClipboardCheck}
              title={t('problem.late')}
              body={t('problem.lateBody', { days: d.days })}
              action={{ label: t('support.write'), go: () => router.replace('/support') }}
            />
          ) : (
            <>
              <Text>{t('problem.intro')}</Text>
              <Text v="h3">{t('problem.what')}</Text>
              {d.categories.map((c) => (
                <Choice
                  key={c}
                  label={t(`dispute.${c}`)}
                  on={category === c}
                  onPress={() => setCategory(c)}
                />
              ))}
              <Text v="h3">{t('problem.which')}</Text>
              {d.orders.map((o) => (
                <Choice
                  key={o.id}
                  label={`#${o.number} · ${o.with}`}
                  // A rider is paid for the trip: what the customer paid isn't theirs to see.
                  note={[dayName(o.at), APP !== 'rider' && formatMoney(o.total)].filter(Boolean).join(' · ')}
                  on={order === o.id}
                  onPress={() => setOrder(order === o.id && !from.order ? null : o.id)}
                />
              ))}
              {!d.orders.length && <Text v="small">{t('problem.noOrders', { days: d.days })}</Text>}
              <Field
                label={t('refund.reason')}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={1000}
                note={t('problem.describe')}
                style={{ minHeight: 120, paddingVertical: 14, textAlignVertical: 'top' }}
              />
              <Card>
                <EvidencePick of={photos} onChange={setPhotos} />
              </Card>
              <Text v="small">{t('problem.fair')}</Text>
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

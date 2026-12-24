import { okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { CircleCheck } from '@/components/icons';
import { useState } from 'react';
import { message, Notice } from '@/components/states';
import { Button, Choice, ErrorText, Field, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useSession } from '@/stores/session';

/** Writes to KIOSK. `?order=` ties the message to an order; `&dispute=1` opens a dispute about it. */
export default function Support() {
  const router = useRouter();
  const { order, number, dispute } = useLocalSearchParams<{
    order?: string;
    number?: string;
    dispute?: string;
  }>();
  const signedIn = useSession((s) => s.signedIn);
  const [text, setText] = useState('');
  const [disputed, setDisputed] = useState(dispute === '1');
  const send = useMutation({
    mutationFn: () =>
      api('POST', '/v1/me/support', okResponse, {
        message: text.trim(),
        dispute: disputed,
        ...(order && { orderId: order }),
      }),
  });
  if (!signedIn) return <Redirect href="/" />;
  if (send.isSuccess)
    return (
      <Screen title={t('support.title')}>
        <Notice
          icon={CircleCheck}
          title={t('support.sent')}
          body={t('support.sentBody')}
          action={{ label: t('common.back'), go: () => router.back() }}
        />
      </Screen>
    );
  return (
    <Screen
      title={t('support.title')}
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button
            label={t('support.send')}
            disabled={text.trim().length < 5}
            busy={send.isPending}
            onPress={() => send.mutate()}
          />
        </>
      }
    >
      <Text>{number ? t('support.aboutOrder', { number }) : t('support.intro')}</Text>
      <Field
        label={t('support.message')}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={1000}
        style={{ minHeight: 140, paddingVertical: 14, textAlignVertical: 'top' }}
      />
      <Choice
        many
        label={t('support.dispute')}
        note={t('support.disputeNote')}
        on={disputed}
        onPress={() => setDisputed(!disputed)}
      />
    </Screen>
  );
}

import { okResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { CircleCheck } from '@kiosk/ui/icons';
import { useState } from 'react';
import { message, Notice } from '@kiosk/ui/states';
import { Button, ErrorText, Field, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { api } from '@kiosk/api-client';
import { useSession } from '..';

/** Writes to KIOSK. `?order=` ties the message to an order. A dispute has a page of its own. */
export default function Support() {
  const router = useRouter();
  const { order, number } = useLocalSearchParams<{ order?: string; number?: string }>();
  const signedIn = useSession((s) => s.signedIn);
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () =>
      api('POST', '/v1/me/support', okResponse, {
        message: text.trim(),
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
      <Text v="small">{t('support.dispute')}</Text>
      <Button
        kind="outline"
        label={t('problem.report')}
        onPress={() => router.push({ pathname: '/report', params: order ? { order } : {} })}
      />
    </Screen>
  );
}

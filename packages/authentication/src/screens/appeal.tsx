import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import { Button, ErrorText, Field, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { message } from '@kiosk/ui/states';
import { madeResponse } from '@kiosk/validation';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useSession } from '..';

/** Asks somebody else at KIOSK to look again: at a decision (`?of=`), limits on an account, or a pause. */
export default function Appeal() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const { about, of } = useLocalSearchParams<{ about: 'dispute' | 'limits' | 'suspension'; of?: string }>();
  const [text, setText] = useState('');
  const send = useAct(
    () =>
      of
        ? api('POST', `/v1/me/disputes/${of}/appeal`, madeResponse, { message: text.trim() })
        : api('POST', '/v1/me/appeals', madeResponse, { about, message: text.trim() }),
    ['problems'],
    ({ id }) => router.replace({ pathname: '/problems/[id]', params: { id } }),
  );
  if (!signedIn) return <Redirect href="/" />;
  return (
    <Screen
      title={t('held.appeal')}
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button
            label={t('support.send')}
            disabled={text.trim().length < 10}
            busy={send.isPending}
            onPress={() => send.mutate()}
          />
        </>
      }
    >
      <Text>{t('appeal.intro')}</Text>
      <Field
        label={t('appeal.words')}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={1000}
        note={t('problem.describe')}
        style={{ minHeight: 140, paddingVertical: 14, textAlignVertical: 'top' }}
      />
      <Text v="small">{t('appeal.after')}</Text>
    </Screen>
  );
}

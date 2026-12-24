import { FAIL_REASONS } from '@kiosk/shared-types';
import { riderJob } from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { message } from '@/components/states';
import { Button, Choice, colors, ErrorText, Field, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useRoleKey } from '@/lib/query';
import { useAct } from '@/lib/work';

export default function Failed() {
  const { id, job } = useLocalSearchParams<{ id: string; job: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey()('jobs', job);
  const [reason, setReason] = useState<string>(FAIL_REASONS[0].key);
  const [note, setNote] = useState('');
  const send = useAct(
    () =>
      api('POST', `/v1/rider/drops/${id}/fail`, riderJob, {
        reason,
        ...(note.trim() && { note: note.trim() }),
      }),
    ['jobs', 'rider', 'earnings', 'history'],
    (next) => {
      client.setQueryData(key, next);
      router.back();
    },
  );
  return (
    <Screen
      title={t('failed.title')}
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button kind="red" label={t('failed.send')} busy={send.isPending} onPress={() => send.mutate()} />
        </>
      }
    >
      <Text>{t('failed.body')}</Text>
      {FAIL_REASONS.map((r) => (
        <Choice
          key={r.key}
          tint={colors.charcoal}
          label={t(`failed.${r.key}`)}
          on={reason === r.key}
          onPress={() => setReason(r.key)}
        />
      ))}
      <Field
        label={t('failed.details')}
        value={note}
        onChangeText={setNote}
        maxLength={300}
        placeholder={t('failed.hint')}
      />
      <Text v="small">{t('failed.return')}</Text>
    </Screen>
  );
}

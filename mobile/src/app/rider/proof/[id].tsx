import { riderJob } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera } from '@/components/icons';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { message } from '@/components/states';
import { Button, colors, ErrorText, Screen, Text, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { takePhoto, upload, type Picked } from '@/lib/files';
import { useRoleKey } from '@/lib/query';
import { useAct } from '@/lib/work';

export default function Proof() {
  const { id, job } = useLocalSearchParams<{ id: string; job: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey()('jobs', job);
  const [photo, setPhoto] = useState<Picked | null>(null);
  const shoot = useMutation({ mutationFn: takePhoto, onSuccess: (p) => p && setPhoto(p) });
  const send = useAct(
    async () => api('POST', `/v1/rider/drops/${id}/photo`, riderJob, { key: await upload('proof', photo!) }),
    ['jobs', 'rider', 'earnings', 'history'],
    (next) => {
      client.setQueryData(key, next);
      router.back();
    },
  );
  const error = send.error ?? shoot.error;
  return (
    <Screen
      title={t('proof.title')}
      footer={
        <>
          {error && <ErrorText>{message(error)}</ErrorText>}
          {photo && (
            <Button
              kind="green"
              label={t('proof.send')}
              busy={send.isPending}
              onPress={() => send.mutate()}
            />
          )}
          <Button
            kind={photo ? 'outline' : 'green'}
            icon={Camera}
            label={t(photo ? 'doc.retake' : 'doc.take')}
            busy={shoot.isPending}
            disabled={send.isPending}
            onPress={() => shoot.mutate()}
          />
        </>
      }
    >
      <Tip icon={Camera}>{t('proof.body')}</Tip>
      {photo ? (
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel={t('proof.title')}
          resizeMode="cover"
          style={{ flex: 1, minHeight: 320, borderRadius: 18 }}
        />
      ) : (
        <View
          style={{
            flex: 1,
            minHeight: 320,
            borderRadius: 18,
            backgroundColor: '#1F2937',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text color={colors.white}>{t('proof.empty')}</Text>
        </View>
      )}
    </Screen>
  );
}

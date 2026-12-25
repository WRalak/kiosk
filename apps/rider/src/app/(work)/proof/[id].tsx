import { riderJob } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera } from '@kiosk/ui/icons';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { message } from '@kiosk/ui/states';
import { Button, Choice, colors, ErrorText, Screen, Text, Tip } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { takePhoto, upload, type Picked } from '@kiosk/ui/files';
import { useAct } from '@kiosk/api-client/query';

export default function Proof() {
  const { id, job, age } = useLocalSearchParams<{ id: string; job: string; age?: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const key = ['jobs', job];
  const [idSeen, setIdSeen] = useState(false);
  const [photo, setPhoto] = useState<Picked | null>(null);
  const shoot = useMutation({ mutationFn: takePhoto, onSuccess: (p) => p && setPhoto(p) });
  const send = useAct(
    async () =>
      api('POST', `/v1/rider/drops/${id}/photo`, riderJob, {
        key: await upload('proof', photo!),
        idChecked: idSeen,
      }),
    ['jobs', 'rider', 'earnings', 'history'],
    (next) => {
      client.setQueryData(key, next);
      router.back();
    },
  );
  const error = send.error ?? shoot.error;
  return (
    <Screen
      title={t('hand.photo')}
      footer={
        <>
          {error && <ErrorText>{message(error)}</ErrorText>}
          {photo && (
            <Button
              kind="green"
              label={t('hand.photoSend')}
              busy={send.isPending}
              disabled={Boolean(age) && !idSeen}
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
      {age && (
        <Choice
          many
          label={t('hand.id', { age })}
          note={t('hand.idNote')}
          on={idSeen}
          onPress={() => setIdSeen(!idSeen)}
        />
      )}
      {photo ? (
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel={t('hand.photo')}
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

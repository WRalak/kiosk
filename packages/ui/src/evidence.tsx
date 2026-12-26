import { APP } from '@kiosk/api-client/config';
import { useMutation } from '@tanstack/react-query';
import { Image, View } from 'react-native';
import { choosePhoto, takePhoto, upload, type Picked } from './files';
import { t } from './i18n';
import { Camera, ImageIcon, X } from './icons';
import { message } from './states';
import { Button, colors, ErrorText, IconButton, Row, Text } from '.';

export interface Evidence {
  key: string;
  uri: string;
}
const MOST = 5;

/** Photos that show what happened. Each goes to private storage as soon as it is picked. */
export function EvidencePick({ of, onChange }: { of: Evidence[]; onChange: (next: Evidence[]) => void }) {
  const send = useMutation({
    mutationFn: async (pick: () => Promise<Picked | null>) => {
      const file = await pick();
      return file && { key: await upload('evidence', file), uri: file.uri };
    },
    onSuccess: (file) => file && onChange([...of, file]),
  });
  const full = of.length >= MOST;
  return (
    <View style={{ gap: 10 }}>
      <Text v="strong">{t('problem.photos')}</Text>
      <Text v="small">{t('problem.photosNote', { n: MOST })}</Text>
      {of.length > 0 && (
        <Row style={{ flexWrap: 'wrap' }}>
          {of.map((e, i) => (
            <View key={e.key}>
              <Image
                source={{ uri: e.uri }}
                accessibilityLabel={t('problem.photo', { n: i + 1 })}
                style={{ width: 88, height: 88, borderRadius: 12, backgroundColor: colors.sand }}
              />
              <IconButton
                icon={X}
                size={16}
                label={t('problem.photoOff', { n: i + 1 })}
                onPress={() => onChange(of.filter((x) => x !== e))}
                style={{ position: 'absolute', top: -8, right: -8 }}
              />
            </View>
          ))}
        </Row>
      )}
      {!full && (
        <Row>
          {/* The customer app never asks for the camera: a photo is taken with the phone's own, and chosen here. */}
          {APP !== 'customer' && (
            <Button
              small
              kind="quiet"
              icon={Camera}
              style={{ flex: 1 }}
              label={t('problem.take')}
              busy={send.isPending && send.variables === takePhoto}
              disabled={send.isPending}
              onPress={() => send.mutate(takePhoto)}
            />
          )}
          <Button
            small
            kind="quiet"
            {...(APP === 'customer' && { icon: ImageIcon })}
            style={{ flex: 1 }}
            label={t('problem.choose')}
            busy={send.isPending && send.variables === choosePhoto}
            disabled={send.isPending}
            onPress={() => send.mutate(choosePhoto)}
          />
        </Row>
      )}
      {send.error && <ErrorText>{message(send.error)}</ErrorText>}
    </View>
  );
}

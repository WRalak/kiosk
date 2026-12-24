import { REQUIRED_DOCUMENTS, type DocumentType } from '@kiosk/shared-types';
import { useMutation } from '@tanstack/react-query';
import { Camera, Check, FileText } from '@/components/icons';
import { View } from 'react-native';
import { t } from '@/i18n';
import { chooseFile, takePhoto, upload, type Picked } from '@/lib/files';
import { message } from './states';
import { Button, Card, colors, ErrorText, Row, Text } from './ui';

export type Sent = Partial<Record<DocumentType, string>>;
export const documentList = (sent: Sent) =>
  Object.entries(sent).map(([type, key]) => ({ type: type as DocumentType, key }));
export const missing = (kind: keyof typeof REQUIRED_DOCUMENTS, sent: Sent) =>
  REQUIRED_DOCUMENTS[kind].some((type) => !sent[type]);

/** One document of an application. It goes to private storage as soon as it is picked. */
export function DocumentCard({
  type,
  sent,
  onSent,
}: {
  type: DocumentType;
  sent: Sent;
  onSent: (key: string) => void;
}) {
  const done = Boolean(sent[type]);
  const send = useMutation({
    mutationFn: async (pick: () => Promise<Picked | null>) => {
      const file = await pick();
      return file && upload('document', file);
    },
    onSuccess: (key) => key && onSent(key),
  });
  const Icon = done ? Check : FileText;
  return (
    <Card>
      <Row gap={12}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: done ? colors.greenTint : colors.sand,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={20} color={done ? colors.green : colors.charcoal} />
        </View>
        <View style={{ flex: 1 }}>
          <Text v="strong">{t(`doc.${type}`)}</Text>
          <Text v="tiny">{t(done ? 'doc.sent' : `doc.${type}Note`)}</Text>
        </View>
      </Row>
      <Row>
        <Button
          small
          kind="quiet"
          icon={Camera}
          style={{ flex: 1 }}
          label={t(done ? 'doc.retake' : 'doc.take')}
          busy={send.isPending && send.variables === takePhoto}
          disabled={send.isPending}
          onPress={() => send.mutate(takePhoto)}
        />
        <Button
          small
          kind="quiet"
          style={{ flex: 1 }}
          label={t('doc.choose')}
          busy={send.isPending && send.variables === chooseFile}
          disabled={send.isPending}
          onPress={() => send.mutate(chooseFile)}
        />
      </Row>
      {send.error && <ErrorText>{message(send.error)}</ErrorText>}
    </Card>
  );
}

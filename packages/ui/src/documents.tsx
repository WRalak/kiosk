import type { DocumentType } from '@kiosk/shared-types';
import { useMutation } from '@tanstack/react-query';
import { Camera, Check, FileText } from './icons';
import { Image, View } from 'react-native';
import { t } from './i18n';
import { takePhoto, upload, type Picked } from './files';
import { chooseFile } from './papers';
import { message } from './states';
import { Badge, Button, Card, colors, ErrorText, Row, Text } from '.';

/** A document as this phone knows it: one sent just now has its key and picture, an earlier one is only `true`. */
export type SentDocument = { key: string; uri: string; type: string } | true;

/** One document of an application. It goes to private storage as soon as it is picked. */
export function DocumentCard({
  type,
  sent,
  optional = false,
  onFile = false,
  error,
  onSent,
}: {
  type: DocumentType;
  sent: SentDocument | undefined;
  optional?: boolean;
  /** KIOSK has one already, so it is only sent again when it changed. */
  onFile?: boolean;
  error?: string | undefined;
  onSent: (file: Exclude<SentDocument, true>) => void;
}) {
  const send = useMutation({
    mutationFn: async (pick: () => Promise<Picked | null>) => {
      const file = await pick();
      return file && { key: await upload('document', file), uri: file.uri, type: file.type };
    },
    onSuccess: (file) => file && onSent(file),
  });
  const has = sent || onFile;
  const Icon = has ? Check : FileText;
  const picture = sent && sent !== true && sent.type.startsWith('image/') ? sent.uri : null;
  return (
    <Card style={error ? { borderWidth: 1, borderColor: colors.red } : undefined}>
      <Row gap={12}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: has ? colors.greenTint : colors.sand,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={20} color={has ? colors.green : colors.charcoal} />
        </View>
        <View style={{ flex: 1 }}>
          <Text v="strong">{t(`doc.${type}`)}</Text>
          <Text v="tiny">{t(sent ? 'doc.sent' : onFile ? 'doc.onFile' : `doc.${type}Note`)}</Text>
        </View>
        {optional && !sent && <Badge label={t('doc.optional')} tone="sand" />}
      </Row>
      {picture && (
        <Image
          source={{ uri: picture }}
          resizeMode="contain"
          accessibilityLabel={t('doc.preview', { doc: t(`doc.${type}`) })}
          style={{ height: 180, borderRadius: 12, backgroundColor: colors.sand }}
        />
      )}
      <Row>
        <Button
          small
          kind="quiet"
          icon={Camera}
          style={{ flex: 1 }}
          label={t(sent ? 'doc.retake' : 'doc.take')}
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
      {(send.error || error) && <ErrorText>{send.error ? message(send.error) : error}</ErrorText>}
    </Card>
  );
}

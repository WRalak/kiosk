import { businessLicences, licenceBody, type BusinessLicences } from '@kiosk/validation';
import { problems } from '@kiosk/api-client/check';
import { api } from '@kiosk/api-client';
import { useAct, useLoad } from '@kiosk/api-client/query';
import {
  Badge,
  Button,
  Card,
  Choice,
  colors,
  ErrorText,
  Field,
  Row,
  Screen,
  Text,
  type Tone,
} from '@kiosk/ui';
import { takePhoto, upload, type Picked } from '@kiosk/ui/files';
import { chooseFile } from '@kiosk/ui/papers';
import { Pick } from '@kiosk/ui/form';
import { Camera, IdCard } from '@kiosk/ui/icons';
import { Bones, Loaded, message, Notice } from '@kiosk/ui/states';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';

const TONES: Record<BusinessLicences['licences'][number]['status'], Tone> = {
  pending: 'yellow',
  approved: 'green',
  rejected: 'red',
  expired: 'red',
  withdrawn: 'sand',
};

/** What a shop needs before it may sell anything with a minimum age. KIOSK staff decide; this page only sends. */
export default function Licences() {
  const page = useLoad(['licences'], () => api('GET', '/v1/business/licences', businessLicences));
  return (
    <Screen
      title={t('licence.title')}
      refresh={{ busy: page.isRefetching && !page.isPending, go: () => void page.refetch() }}
    >
      <Loaded query={page} bones={<Bones of="row" count={4} />}>
        {(data) => <Page data={data} />}
      </Loaded>
    </Screen>
  );
}

function Page({ data }: { data: BusinessLicences }) {
  if (!data.open && !data.licences.length)
    return <Notice icon={IdCard} title={t('licence.off')} body={t('licence.offBody')} />;
  const waiting = data.licences.filter((l) => l.status === 'pending').map((l) => l.kind);
  const wanted = data.required.filter((kind) => !waiting.includes(kind));
  return (
    <>
      <Card tint={data.selling ? colors.greenTint : colors.orangeTint}>
        <Text v="strong">{t(data.selling ? 'licence.selling' : 'licence.notSelling')}</Text>
        {!data.open && (
          <Text v="small" color={colors.charcoal}>
            {t('licence.offBody')}
          </Text>
        )}
        {data.hiddenProducts > 0 && (
          <Text v="small" color={colors.charcoal}>
            {t(data.hiddenProducts === 1 ? 'licence.hiddenOne' : 'licence.hidden', {
              n: data.hiddenProducts,
            })}
          </Text>
        )}
      </Card>
      {data.licences.map((l) => (
        <Card key={l.id}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text v="strong">{l.kind}</Text>
              <Text v="small">{`${l.number} · ${l.issuer}`}</Text>
              <Text v="small">{t('licence.until', { date: l.expiresOn })}</Text>
            </View>
            <Badge label={t(`licence.${l.status}`)} tone={TONES[l.status]} />
          </Row>
          {l.note && <Text v="small">{l.note}</Text>}
        </Card>
      ))}
      {data.open && wanted.length > 0 && <Send data={data} kinds={wanted} />}
    </>
  );
}

function Send({ data, kinds }: { data: BusinessLicences; kinds: string[] }) {
  const empty = { kind: kinds.length === 1 ? kinds[0]! : '', number: '', issuer: '', expiresOn: '' };
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState('');
  const [agreed, setAgreed] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const body = { ...form, file, acceptTerms: data.version };
  const bad = problems(licenceBody, body);
  const pick = useMutation({
    mutationFn: async (from: () => Promise<Picked | null>) => {
      const picked = await from();
      return picked && upload('document', picked);
    },
    onSuccess: (key) => key && setFile(key),
  });
  const send = useAct(
    () => api('POST', '/v1/business/licences', businessLicences, body),
    ['licences'],
    () => {
      setForm({ ...empty, kind: '' });
      setFile('');
      setTried(false);
    },
  );
  const ready = !Object.keys(bad).length && agreed === data.version;
  const field = (name: 'number' | 'issuer' | 'expiresOn', props: Partial<Parameters<typeof Field>[0]>) => (
    <Field
      label={t(`licence.${name}`)}
      value={form[name]}
      onChangeText={(v) => put({ [name]: v })}
      autoCorrect={false}
      error={tried && bad[name] ? t(`licence.bad.${name}`) : undefined}
      {...props}
    />
  );
  return (
    <Card>
      <Text v="h3">{t('licence.send')}</Text>
      <Text v="small">{t('licence.sendBody')}</Text>
      <Pick
        label={t('licence.kind')}
        options={kinds.map((key) => ({ key, label: key }))}
        on={[form.kind]}
        onPick={(kind) => put({ kind })}
        error={tried && bad.kind ? t('licence.bad.kind') : undefined}
      />
      {field('number', { maxLength: 60 })}
      {field('issuer', { maxLength: 120 })}
      {field('expiresOn', { maxLength: 10, placeholder: '2027-12-31' })}
      <Row>
        <Button
          small
          kind="quiet"
          icon={Camera}
          style={{ flex: 1 }}
          label={t(file ? 'doc.retake' : 'doc.take')}
          busy={pick.isPending && pick.variables === takePhoto}
          disabled={pick.isPending}
          onPress={() => pick.mutate(takePhoto)}
        />
        <Button
          small
          kind="quiet"
          style={{ flex: 1 }}
          label={t('doc.choose')}
          busy={pick.isPending && pick.variables === chooseFile}
          disabled={pick.isPending}
          onPress={() => pick.mutate(chooseFile)}
        />
      </Row>
      {file !== '' && <Text v="small">{t('doc.sent')}</Text>}
      {pick.error && <ErrorText>{message(pick.error)}</ErrorText>}
      {tried && bad.file && <ErrorText>{t('licence.bad.file')}</ErrorText>}
      <Text v="label">{t('licence.terms')}</Text>
      <Text v="small">{data.terms}</Text>
      <Choice
        many
        label={t('licence.agree', { age: data.minimumAge })}
        on={agreed === data.version}
        onPress={() => setAgreed(agreed === data.version ? null : data.version)}
      />
      {tried && agreed !== data.version && <ErrorText>{t('licence.bad.agree')}</ErrorText>}
      {send.error && <ErrorText>{message(send.error)}</ErrorText>}
      <Button
        label={t('licence.send')}
        busy={send.isPending}
        disabled={pick.isPending}
        onPress={() => (ready ? send.mutate() : setTried(true))}
      />
    </Card>
  );
}

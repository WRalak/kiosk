import type { VEHICLES } from '@kiosk/shared-types';
import { REQUIRED_DOCUMENTS, type Estate } from '@kiosk/shared-types';
import { meResponse, riderApplication } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { DocumentCard, documentList, missing, type Sent } from '@kiosk/ui/documents';
import { Pick } from '@kiosk/ui/form';
import { EstatePick } from '@kiosk/ui/place';
import { useMarket } from '@kiosk/api-client/market';
import { problems } from '@kiosk/api-client/check';
import { message } from '@kiosk/ui/states';
import { Button, Card, colors, ErrorText, Field, Line, Screen, Steps, Text, Tip } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { useSession } from '@kiosk/authentication';

export default function ApplyRider() {
  const router = useRouter();
  const { signedIn, me, setMe } = useSession();
  const { vehicles } = useMarket();
  const [page, setPage] = useState(0);
  const [tried, setTried] = useState(false);
  const [vehicle, setVehicle] = useState<(typeof VEHICLES)[number]>('motorbike');
  const [plate, setPlate] = useState('');
  const [estate, setEstate] = useState<Estate | null>(null);
  const [sent, setSent] = useState<Sent>({});
  const kind = vehicle === 'bicycle' ? 'bicycle' : 'rider';
  const needed = REQUIRED_DOCUMENTS[kind];
  const body = {
    role: 'rider' as const,
    vehicle,
    estate,
    ...(vehicle !== 'bicycle' && { plate }),
    documents: documentList(sent).filter((d) => (needed as readonly string[]).includes(d.type)),
  };
  const bad = problems(riderApplication, body);
  const stuck = page === 0 ? Boolean(bad.plate || bad.estate) : page === 1 && missing(kind, sent);
  const send = useMutation({
    mutationFn: () => api('POST', '/v1/me/applications', meResponse, body),
    onSuccess: (next) => {
      setMe(next);
      router.replace('/status');
    },
  });
  if (!signedIn) return <Redirect href="/" />;
  const next = () => {
    if (stuck) return setTried(true);
    setTried(false);
    if (page < 2) setPage(page + 1);
    else send.mutate();
  };
  return (
    <Screen
      title={t('apply.rider')}
      onBack={() =>
        page ? setPage(page - 1) : router.canGoBack() ? router.back() : router.replace('/status')
      }
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button
            kind="green"
            label={t(page === 2 ? 'apply.submit' : 'common.continue')}
            busy={send.isPending}
            onPress={next}
          />
        </>
      }
    >
      <Steps of={3} at={page + 1} color={colors.green} />
      <Text v="h1">{t(`apply.ride${page}` as 'apply.ride0')}</Text>
      {page === 0 && (
        <>
          <Pick
            accent="green"
            label={t('apply.vehicle')}
            options={vehicles.map((key) => ({ key, label: t(`vehicle.${key}`) }))}
            on={[vehicle]}
            onPick={setVehicle}
          />
          {vehicle !== 'bicycle' && (
            <Field
              label={t('apply.plate')}
              placeholder="KMFA 123B"
              value={plate}
              onChangeText={setPlate}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={9}
              error={tried && bad.plate ? t('apply.bad.plate') : undefined}
            />
          )}
          <EstatePick
            accent="green"
            label={t('apply.where')}
            value={estate ?? undefined}
            onPick={setEstate}
            error={tried && bad.estate ? t('apply.bad.estate') : undefined}
          />
          <Tip>{t('apply.riderPay')}</Tip>
        </>
      )}
      {page === 1 && (
        <>
          <Text>{t('apply.docsIntro')}</Text>
          {needed.map((type) => (
            <DocumentCard
              key={type}
              type={type}
              sent={sent}
              onSent={(key) => setSent((s) => ({ ...s, [type]: key }))}
            />
          ))}
          {tried && stuck && <ErrorText>{t('apply.docsMissing')}</ErrorText>}
        </>
      )}
      {page === 2 && (
        <>
          <Card>
            <Line label={t('profile.name')} value={me?.name ?? ''} />
            <Line label={t('apply.vehicle')} value={t(`vehicle.${vehicle}`)} />
            {vehicle !== 'bicycle' && <Line label={t('apply.plate')} value={plate.toUpperCase()} />}
            <Line label={t('apply.where')} value={estate ?? ''} />
            <Line label={t('apply.docs')} value={t('doc.count', { n: body.documents.length })} />
          </Card>
          <Tip>{t('apply.riderRules')}</Tip>
        </>
      )}
    </Screen>
  );
}

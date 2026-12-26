import { Badge, Button, Card, colors, Confirm, ErrorText, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import type { Registration } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Answers, canSend, dropChange, STATUS_TONE, Told, useRegistration } from '../registration';
import { useWorkGate } from '../work';
import { Timeline } from './status';

/** What KIOSK checked and approved. Changing any of it starts a new check, and the old stays in use until then. */
export default function VerifiedDetails() {
  const gate = useWorkGate();
  const query = useRegistration();
  if (gate) return <Redirect href={gate} />;
  return (
    <Loaded
      query={query}
      bones={
        <Screen title={t('reg.details')}>
          <Bones of="row" count={6} />
        </Screen>
      }
    >
      {({ registration, change }) => (
        <Screen
          title={t('reg.details')}
          refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}
        >
          {change && <Change change={change} />}
          {registration ? (
            <Approved reg={registration} waiting={change !== null} />
          ) : (
            <Text>{t('reg.noDetails')}</Text>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

function Approved({ reg, waiting }: { reg: Registration; waiting: boolean }) {
  const router = useRouter();
  return (
    <>
      <Card gap={12}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Badge label={t(`reg.status.${reg.status}`)} tone={STATUS_TONE[reg.status]} />
          <Text v="tiny">{reg.reference}</Text>
        </Row>
        <Text>{t('reg.detailsBody')}</Text>
        {!waiting && reg.status === 'approved' && (
          <Button
            kind="outline"
            label={t('reg.changeDetails')}
            onPress={() => router.push('/apply?kind=change')}
          />
        )}
      </Card>
      <Answers form={reg.form} />
      <Card gap={12}>
        {reg.idEnds && <Told label={t('reg.idNumber')} value={t('reg.idEnds', { ends: reg.idEnds })} />}
        {reg.documents.map((d) => (
          <Told key={d} label={t(`doc.${d}`)} value={t('reg.docOnFile')} />
        ))}
      </Card>
      <Timeline of={reg} />
    </>
  );
}

function Change({ change }: { change: Registration }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const drop = useMutation({ mutationFn: dropChange, onSuccess: () => setAsking(false) });
  const mine = canSend(change.status);
  return (
    <Card border={colors.yellow} gap={12}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge label={t(`reg.status.${change.status}`)} tone={STATUS_TONE[change.status]} />
        <Text v="tiny">{change.reference}</Text>
      </Row>
      <Text v="h3">{t('reg.newDetails')}</Text>
      <Text color={colors.charcoal}>{t(mine ? 'reg.newDetailsYours' : 'reg.newDetailsWait')}</Text>
      {change.note && change.status !== 'draft' && <Told label={t('reg.fromKiosk')} value={change.note} />}
      {mine && (
        <Row>
          <Button
            small
            kind="dark"
            style={{ flex: 1 }}
            label={t('reg.goOn')}
            onPress={() => router.push('/apply?kind=change')}
          />
          <Button
            small
            kind="outline"
            style={{ flex: 1 }}
            label={t('reg.drop')}
            onPress={() => setAsking(true)}
          />
        </Row>
      )}
      {drop.error && <ErrorText>{message(drop.error)}</ErrorText>}
      <Confirm
        open={asking}
        title={t('reg.dropTitle')}
        body={t('reg.dropBody')}
        yes={t('reg.drop')}
        no={t('reg.stay')}
        busy={drop.isPending}
        onYes={() => drop.mutate()}
        onClose={() => setAsking(false)}
      />
    </Card>
  );
}

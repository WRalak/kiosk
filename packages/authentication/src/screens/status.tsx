import { api } from '@kiosk/api-client';
import { APP, TEST_BUILD } from '@kiosk/api-client/config';
import { Badge, Button, Card, colors, ErrorText, Row, Screen, Text } from '@kiosk/ui';
import { t, type SharedKey } from '@kiosk/ui/i18n';
import { Bones, message } from '@kiosk/ui/states';
import { APPLICATION_STATUSES, type ApplicationStatus } from '@kiosk/shared-types';
import { clock, dayName } from '@kiosk/utilities/time';
import { meResponse, type Registration } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSession } from '..';
import { AccountRest, AccountTop } from '../account';
import { canSend, refreshRegistration, STATUS_TONE, useRegistration } from '../registration';
import { AskWhy } from '../problems';
import { grantOf } from '../work';

const STAGES = [
  { key: 'reg.stage.sent', at: ['submitted', 'pending_review'] },
  { key: 'reg.stage.checking', at: ['under_verification', 'info_required'] },
  { key: 'reg.stage.decided', at: ['approved', 'rejected', 'suspended', 'deactivated'] },
] as const satisfies { key: SharedKey; at: readonly ApplicationStatus[] }[];

/** Where it is on its way: sent, being checked, decided. */
function Progress({ status }: { status: ApplicationStatus }) {
  const now = STAGES.findIndex((s) => (s.at as readonly string[]).includes(status));
  return (
    <Row gap={6} style={{ alignItems: 'flex-start' }}>
      {STAGES.map((s, i) => (
        <View key={s.key} style={{ flex: 1, gap: 4 }}>
          <View
            style={{ height: 6, borderRadius: 3, backgroundColor: i <= now ? colors.charcoal : colors.line }}
          />
          <Text v="tiny" color={i === now ? colors.charcoal : undefined}>
            {t(s.key)}
          </Text>
        </View>
      ))}
    </Row>
  );
}

/** Everything that happened to it, with dates and what KIOSK wrote. */
export const Timeline = ({ of }: { of: Registration }) => (
  <Card gap={12}>
    <Text v="strong">{t('reg.history')}</Text>
    {[...of.events].reverse().map((e, i) => (
      <Row key={i} gap={10} style={{ alignItems: 'flex-start' }}>
        <View
          style={{
            width: 10,
            height: 10,
            borderRadius: 5,
            marginTop: 6,
            backgroundColor: i ? colors.line : colors.charcoal,
          }}
        />
        <View style={{ flex: 1 }}>
          <Text color={colors.charcoal}>{t(`reg.is.${e.status}`)}</Text>
          {e.note && <Text v="small">{e.note}</Text>}
          <Text v="tiny">{`${dayName(e.at)}, ${clock(e.at)}`}</Text>
        </View>
      </Row>
    ))}
  </Card>
);

/** Shown until KIOSK has approved the business or rider. The account can be left or deleted from here too. */
export default function ApplicationStatus() {
  const router = useRouter();
  const { signedIn, me, setMe } = useSession();
  const grant = grantOf(me);
  // Asked again by itself, so an answer appears while the page is open.
  const query = useRegistration(30_000);
  const reg = query.data?.registration ?? null;
  const check = useMutation({
    mutationFn: async () => {
      await query.refetch();
      return api('GET', '/v1/me', meResponse);
    },
    onSuccess: setMe,
  });
  const approve = useMutation({
    mutationFn: () => api('POST', `/v1/me/applications/${APP}/test-approve`, meResponse),
    onSuccess: (next) => {
      setMe(next);
      void refreshRegistration();
    },
  });
  // The role opens as soon as the registration says so.
  const opened = reg?.status === 'approved' && grant?.status !== 'approved';
  const { mutate } = check;
  useEffect(() => {
    if (opened) mutate();
  }, [opened, mutate]);
  if (!signedIn) return <Redirect href="/" />;
  const status = reg?.status ?? null;
  // Without an answer from the server there is still what the last sign-in said.
  const known = status ?? (grant ? OF_GRANT[grant.status] : null);
  const failed = check.error ?? approve.error ?? query.error;
  const say = known ?? 'none';
  return (
    <Screen top={18} refresh={{ busy: check.isPending, go: () => check.mutate() }}>
      <AccountTop />
      {query.isPending && !grant ? (
        <Bones of="row" count={3} />
      ) : (
        <Card tint={known ? colors.white : colors.sand} gap={12}>
          {known && (
            <Row style={{ justifyContent: 'space-between' }}>
              <Badge label={t(`reg.status.${known}`)} tone={STATUS_TONE[known]} />
              {reg && <Text v="tiny">{reg.reference}</Text>}
            </Row>
          )}
          <Text v="h2">{t(`reg.title.${say}`)}</Text>
          <Text color={colors.charcoal}>{t(`reg.body.${say}`)}</Text>
          {reg?.note && known !== 'draft' && (
            <Card tint={colors.orangeTint} pad={12} gap={4}>
              <Text v="tiny">{t('reg.fromKiosk')}</Text>
              <Text color={colors.charcoal}>{reg.note}</Text>
            </Card>
          )}
          {known && known !== 'draft' && <Progress status={known} />}
        </Card>
      )}
      {grant?.status === 'approved' && (
        <Button kind="dark" label={t('apply.open')} onPress={() => router.replace('/home')} />
      )}
      {grant?.status !== 'approved' && (!known || canSend(known)) && (
        <Button
          kind="dark"
          label={t(
            !known
              ? 'apply.start'
              : known === 'draft'
                ? 'reg.goOn'
                : known === 'info_required'
                  ? 'reg.sendMore'
                  : 'apply.again',
          )}
          onPress={() => router.push('/apply')}
        />
      )}
      {known && WAITS.includes(known) && (
        <>
          <Button
            kind="outline"
            label={t('apply.check')}
            busy={check.isPending}
            onPress={() => check.mutate()}
          />
          {/* Not drawn in store builds, and the production server refuses it whatever the app shows. */}
          {TEST_BUILD && (
            <Card tint={colors.sand}>
              <Text v="small" color={colors.charcoal}>
                <Text v="small" bold color={colors.charcoal}>
                  {t('apply.testOnly')}
                </Text>{' '}
                {t('apply.testBody')}
              </Text>
              <Button
                small
                kind="quiet"
                label={t('apply.testApprove')}
                busy={approve.isPending}
                onPress={() => approve.mutate()}
              />
            </Card>
          )}
        </>
      )}
      {(known === 'suspended' || known === 'deactivated') && <AskWhy />}
      {failed && <ErrorText>{message(failed)}</ErrorText>}
      {reg && reg.events.length > 0 && <Timeline of={reg} />}
      <AccountRest />
    </Screen>
  );
}
const OF_GRANT = { pending: 'pending_review', approved: 'approved', rejected: 'rejected' } as const;
const WAITS: readonly string[] = APPLICATION_STATUSES.slice(1, 4);

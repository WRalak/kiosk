import { api } from '@kiosk/api-client';
import { APP, TEST_BUILD } from '@kiosk/api-client/config';
import { Badge, Button, Card, colors, ErrorText, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { message } from '@kiosk/ui/states';
import { meResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useSession } from '..';
import { AccountRest, AccountTop } from '../account';
import { grantOf } from '../work';

/** Shown until KIOSK has approved the business or rider. The account can be left or deleted from here too. */
export default function ApplicationStatus() {
  const router = useRouter();
  const { signedIn, me, setMe } = useSession();
  const grant = grantOf(me);
  const check = useMutation({
    mutationFn: () => api('GET', '/v1/me', meResponse),
    onSuccess: setMe,
  });
  const approve = useMutation({
    mutationFn: () => api('POST', `/v1/me/applications/${APP}/test-approve`, meResponse),
    onSuccess: setMe,
  });
  if (!signedIn) return <Redirect href="/" />;
  const state = grant?.status ?? 'none';
  const failed = check.error ?? approve.error;
  return (
    <Screen top={18} refresh={{ busy: check.isPending, go: () => check.mutate() }}>
      <AccountTop />
      <Card
        tint={
          {
            approved: colors.greenTint,
            rejected: colors.redTint,
            pending: colors.yellowTint,
            none: colors.sand,
          }[state]
        }
      >
        {grant && (
          <Badge
            label={t(`grant.${grant.status}`)}
            tone={state === 'approved' ? 'green' : state === 'rejected' ? 'red' : 'yellow'}
          />
        )}
        <Text v="h2">{t(`apply.${state}`)}</Text>
        <Text color={colors.charcoal}>
          {(state === 'rejected' && grant?.note) || t(`apply.${state}Body`)}
        </Text>
      </Card>
      {state === 'approved' && (
        <Button kind="dark" label={t('apply.open')} onPress={() => router.replace('/home')} />
      )}
      {(state === 'rejected' || state === 'none') && (
        <Button
          kind="dark"
          label={t(state === 'none' ? 'apply.start' : 'apply.again')}
          onPress={() => router.push('/apply')}
        />
      )}
      {state === 'pending' && (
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
      {failed && <ErrorText>{message(failed)}</ErrorText>}
      <AccountRest />
    </Screen>
  );
}

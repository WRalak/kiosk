import { meResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { message } from '@/components/states';
import { Badge, Button, Card, colors, ErrorText, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { TEST_BUILD } from '@/lib/config';
import { switchRole } from '@/lib/go';
import { useSession } from '@/stores/session';

export default function ApplicationStatus() {
  const router = useRouter();
  const role = useLocalSearchParams<{ role?: string }>().role === 'rider' ? 'rider' : 'business';
  const { signedIn, me, setMe } = useSession();
  const grant = me?.roles.find((r) => r.role === role);
  const check = useMutation({
    mutationFn: () => api('GET', '/v1/me', meResponse),
    onSuccess: setMe,
  });
  const approve = useMutation({
    mutationFn: () => api('POST', `/v1/me/applications/${role}/test-approve`, meResponse),
    onSuccess: setMe,
  });
  const open = useMutation({
    mutationFn: () => switchRole(role),
    onSuccess: (next) => {
      if (router.canDismiss()) router.dismissAll();
      router.replace(next);
    },
  });
  if (!signedIn) return <Redirect href="/" />;
  if (!grant) return <Redirect href={`/apply/${role}`} />;
  const state = grant.status;
  const failed = check.error ?? approve.error ?? open.error;
  return (
    <Screen
      title={t(`apply.${role}Status`)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/roles'))}
      refresh={{ busy: check.isPending, go: () => check.mutate() }}
    >
      <Card
        tint={
          state === 'approved' ? colors.greenTint : state === 'rejected' ? colors.redTint : colors.yellowTint
        }
      >
        <Badge
          label={t(`roles.${state}`)}
          tone={state === 'approved' ? 'green' : state === 'rejected' ? 'red' : 'yellow'}
        />
        <Text v="h2">{t(`apply.${state}`)}</Text>
        <Text color={colors.charcoal}>
          {state === 'rejected' && grant.note ? grant.note : t(`apply.${state}Body.${role}`)}
        </Text>
      </Card>
      {state === 'approved' && (
        <Button
          kind={role === 'rider' ? 'green' : 'yellow'}
          label={t(`apply.open.${role}`)}
          busy={open.isPending}
          onPress={() => open.mutate()}
        />
      )}
      {state === 'rejected' && (
        <Button label={t('roles.applyAgain')} onPress={() => router.replace(`/apply/${role}`)} />
      )}
      {state === 'pending' && (
        <>
          <Text>{t('apply.meanwhile')}</Text>
          <Button
            kind="outline"
            label={t('apply.shopping')}
            onPress={() => router.replace('/customer/home')}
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
    </Screen>
  );
}

import { APP } from '@kiosk/api-client/config';
import { Button, Card, colors, Screen, Text } from '@kiosk/ui';
import { t, type SharedKey } from '@kiosk/ui/i18n';
import { ClipboardCheck } from '@kiosk/ui/icons';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { dayName } from '@kiosk/utilities/time';
import type { StandingResponse } from '@kiosk/validation';
import { Redirect, useRouter } from 'expo-router';
import { useSession } from '..';
import { ProblemCard, useStanding } from '../problems';

/** Everything this person has reported or been asked about, and anything KIOSK has stopped them doing. */
export default function Problems() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const query = useStanding(signedIn);
  if (!signedIn) return <Redirect href="/" />;
  // Somebody stopped altogether can ask about that, and nothing else.
  const held = query.data?.limits?.what.includes('everything') ?? false;
  return (
    <Screen
      title={t('problem.title')}
      refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}
      footer={
        query.data && !held ? (
          <Button label={t('problem.report')} onPress={() => router.push('/report')} />
        ) : undefined
      }
    >
      <Loaded query={query} bones={<Bones of="row" count={4} />}>
        {(s) => (
          <>
            <Held of={s} />
            {s.problems.map((p) => (
              <ProblemCard key={p.id} of={p} />
            ))}
            {!s.problems.length && !s.limits && !s.suspension && (
              <Notice icon={ClipboardCheck} title={t('problem.none')} body={t('problem.noneBody')} />
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function Held({ of: s }: { of: StandingResponse }) {
  const router = useRouter();
  const card = (about: 'limits' | 'suspension', title: string, lines: string[]) => (
    <Card tint={colors.orangeTint} key={about}>
      <Text v="h3">{title}</Text>
      {lines.map((line) => (
        <Text key={line} color={colors.charcoal}>
          {line}
        </Text>
      ))}
      <Text v="small" color={colors.charcoal}>
        {t(s.canAppeal[about] ? 'held.canAppeal' : 'held.appealed')}
      </Text>
      {s.canAppeal[about] && (
        <Button
          kind="dark"
          label={t('held.appeal')}
          onPress={() => router.push({ pathname: '/appeal', params: { about } })}
        />
      )}
    </Card>
  );
  return (
    <>
      {s.limits &&
        card('limits', t('held.limits'), [
          ...s.limits.what.map((w) => t(`held.${w}` as SharedKey)),
          ...(s.limits.reason ? [t('held.reason', { reason: s.limits.reason })] : []),
          ...(s.limits.until ? [t('held.until', { date: dayName(s.limits.until) })] : []),
        ])}
      {s.suspension &&
        card(
          'suspension',
          APP === 'business'
            ? t(s.suspension.closed ? 'held.shopClosed' : 'held.shopPaused', { name: s.suspension.name })
            : t(s.suspension.closed ? 'held.riderClosed' : 'held.riderPaused'),
          s.suspension.reason ? [t('held.reason', { reason: s.suspension.reason })] : [],
        )}
    </>
  );
}

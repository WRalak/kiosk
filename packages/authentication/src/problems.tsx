import { api } from '@kiosk/api-client';
import { useLoad, usePolled } from '@kiosk/api-client/query';
import { Badge, Button, Card, colors, Row, Text, type Tone } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { dayName } from '@kiosk/utilities/time';
import { problemResponse, standingResponse, type Problem } from '@kiosk/validation';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

/** What this person has told KIOSK about, and whether KIOSK has stopped them doing anything. */
export const useStanding = (on = true) =>
  useLoad(['problems'], () => api('GET', '/v1/me/standing', standingResponse), { enabled: on });
/** One of them. Asked again by itself, so an answer appears while the page is open. */
export const useProblem = (id: string) =>
  usePolled(['problems', id], () => api('GET', `/v1/me/disputes/${id}`, problemResponse), 30_000);

const TONES: Record<Problem['status'], Tone> = {
  sent: 'sand',
  looking: 'yellow',
  waiting: 'orange',
  decided: 'green',
};

/** What it is about, in this person's words. */
export const titleOf = (p: Problem): string =>
  p.about ? t(`appeal.${p.about}`) : p.category ? t(`dispute.${p.category}`) : t('problem.one');
export const ProblemBadge = ({ of: p }: { of: Problem }) =>
  p.decision ? (
    <Badge label={t(`decided.${p.decision}`)} tone={p.decision === 'upheld' ? 'green' : 'sand'} />
  ) : (
    <Badge label={t(`problem.is.${p.status}`)} tone={TONES[p.status]} />
  );

export function ProblemCard({ of: p }: { of: Problem }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/problems/[id]', params: { id: p.id } })}
    >
      <Card border={p.status === 'waiting' ? colors.orange : undefined} gap={6}>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text v="strong">{p.kind === 'asked' ? t('problem.asked') : titleOf(p)}</Text>
            <Text v="small">
              {[p.order && `#${p.order.number}`, p.reference, dayName(p.at)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <ProblemBadge of={p} />
        </Row>
        <Text v="small" color={colors.charcoal} numberOfLines={2}>
          {p.message}
        </Text>
      </Card>
    </Pressable>
  );
}

/** Shown where a shop or a rider reads that they are paused: why, and how to ask for another look. */
export function AskWhy() {
  const router = useRouter();
  return <Button small kind="dark" label={t('held.why')} onPress={() => router.push('/problems')} />;
}

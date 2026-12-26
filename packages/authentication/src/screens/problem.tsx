import { api } from '@kiosk/api-client';
import { reachable } from '@kiosk/api-client/config';
import { useAct } from '@kiosk/api-client/query';
import { Button, Card, colors, Confirm, ErrorText, Field, Line, Row, Screen, Text } from '@kiosk/ui';
import { EvidencePick, type Evidence } from '@kiosk/ui/evidence';
import { t, type SharedKey } from '@kiosk/ui/i18n';
import { FileText } from '@kiosk/ui/icons';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import { formatMoney } from '@kiosk/utilities';
import { clock, dayName } from '@kiosk/utilities/time';
import { okResponse, type ProblemResponse } from '@kiosk/validation';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import { useSession } from '..';
import { ProblemBadge, titleOf, useProblem } from '../problems';

/** One problem: where it stands, everything said, what was sent, and how it ended. */
export default function ProblemPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const signedIn = useSession((s) => s.signedIn);
  const query = useProblem(id);
  if (!signedIn) return <Redirect href="/" />;
  return (
    <Screen
      title={query.data?.reference ?? t('problem.one')}
      refresh={{ busy: query.isRefetching, go: () => void query.refetch() }}
    >
      <Loaded query={query} bones={<Bones of="row" count={4} />}>
        {(p) => <Detail of={p} />}
      </Loaded>
    </Screen>
  );
}

const when = (at: string) => `${dayName(at)}, ${clock(at)}`;

function Detail({ of: p }: { of: ProblemResponse }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Evidence[]>([]);
  const [asking, setAsking] = useState(false);
  const add = useAct(
    () =>
      api('POST', `/v1/me/disputes/${p.id}/messages`, okResponse, {
        message: text.trim(),
        files: photos.map((x) => x.key),
      }),
    ['problems'],
    () => {
      setText('');
      setPhotos([]);
    },
  );
  const withdraw = useAct(
    () => api('POST', `/v1/me/disputes/${p.id}/withdraw`, okResponse),
    ['problems'],
    () => setAsking(false),
  );
  return (
    <>
      <Card>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text v="h3">{p.kind === 'asked' ? t('problem.asked') : titleOf(p)}</Text>
            <Text v="small">{[p.order && `#${p.order.number}`, when(p.at)].filter(Boolean).join(' · ')}</Text>
          </View>
          <ProblemBadge of={p} />
        </Row>
        {!p.decision && <Text v="small">{t(`problem.next.${p.status}` as SharedKey)}</Text>}
      </Card>
      {p.decision && (
        <Card tint={p.decision === 'upheld' || p.decision === 'partly' ? colors.greenTint : colors.sand}>
          <Text v="strong">{t(`decided.${p.decision}`)}</Text>
          {p.outcome && <Text color={colors.charcoal}>{p.outcome}</Text>}
          {p.decidedAt && <Text v="tiny">{when(p.decidedAt)}</Text>}
        </Card>
      )}
      {p.refunds.length > 0 && (
        <Card>
          <Text v="strong">{t('problem.refunds')}</Text>
          {p.refunds.map((r, i) => (
            <Line key={i} label={t(`refund.${r.status}` as SharedKey)} value={formatMoney(r.amount)} />
          ))}
        </Card>
      )}
      <Card gap={12}>
        <Text v="strong">{t('problem.thread')}</Text>
        {[{ from: p.kind === 'asked' ? 'kiosk' : 'you', text: p.message, at: p.at }, ...p.thread].map(
          (m, i) => (
            <Card key={i} tint={m.from === 'you' ? colors.sand : colors.yellowTint} pad={12} gap={4}>
              <Text v="tiny">{`${t(m.from === 'you' ? 'problem.you' : 'problem.kiosk')} · ${when(m.at)}`}</Text>
              <Text color={colors.charcoal}>{m.text}</Text>
            </Card>
          ),
        )}
        {p.files.length > 0 && (
          <Row style={{ flexWrap: 'wrap' }}>
            {p.files.map((f, i) => (
              <Pressable
                key={f.id}
                accessibilityRole="imagebutton"
                accessibilityLabel={t('problem.photo', { n: i + 1 })}
                disabled={!f.url}
                onPress={() => f.url && void Linking.openURL(reachable(f.url))}
              >
                {f.pdf || !f.url ? (
                  <View style={{ ...TILE, alignItems: 'center', justifyContent: 'center' }}>
                    <FileText size={26} color={colors.charcoal} />
                  </View>
                ) : (
                  <Image source={{ uri: reachable(f.url) }} style={TILE} />
                )}
              </Pressable>
            ))}
          </Row>
        )}
      </Card>
      {p.canWrite && (
        <Card gap={12}>
          <Field
            label={t('problem.add')}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={1000}
            style={{ minHeight: 96, paddingVertical: 14, textAlignVertical: 'top' }}
          />
          <EvidencePick of={photos} onChange={setPhotos} />
          {add.error && <ErrorText>{message(add.error)}</ErrorText>}
          <Button
            label={t('support.send')}
            busy={add.isPending}
            disabled={text.trim().length < 2 && !photos.length}
            onPress={() => add.mutate()}
          />
        </Card>
      )}
      {p.appealUntil && (
        <Card>
          <Text>{t('appeal.until', { date: dayName(p.appealUntil) })}</Text>
          <Button
            kind="dark"
            label={t('held.appeal')}
            onPress={() => router.push({ pathname: '/appeal', params: { about: 'dispute', of: p.id } })}
          />
        </Card>
      )}
      {p.appealId && (
        <Button
          kind="outline"
          label={t('appeal.open')}
          onPress={() => router.push({ pathname: '/problems/[id]', params: { id: p.appealId! } })}
        />
      )}
      {p.canWithdraw && <Button kind="quiet" label={t('problem.withdraw')} onPress={() => setAsking(true)} />}
      <Confirm
        open={asking}
        title={t('problem.withdrawAsk')}
        body={withdraw.error ? message(withdraw.error) : t('problem.withdrawBody')}
        yes={t('problem.withdraw')}
        no={t('common.back')}
        busy={withdraw.isPending}
        onYes={() => withdraw.mutate()}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
const TILE = { width: 88, height: 88, borderRadius: 12, backgroundColor: colors.sand } as const;

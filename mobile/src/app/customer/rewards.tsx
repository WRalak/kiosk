import { formatKsh } from '@kiosk/utilities';
import { rewardsResponse, type Rewards } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { Share2 } from '@/components/icons';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { Bones, Loaded, message } from '@/components/states';
import { Button, Card, colors, ErrorText, Field, font, Line, Row, Screen, Text, Tip } from '@/components/ui';
import { t, type Key } from '@/i18n';
import { api } from '@/lib/api';
import { useRoleKey, useRoleQuery } from '@/lib/query';
import { dayName } from '@/lib/time';
import { useSession } from '@/stores/session';

const PATH = '/v1/customer/rewards';

export default function RewardsScreen() {
  const signedIn = useSession((s) => s.signedIn);
  const client = useQueryClient();
  const key = useRoleKey()('rewards');
  const rewards = useRoleQuery(['rewards'], () => api('GET', PATH, rewardsResponse), { enabled: signedIn });
  const [code, setCode] = useState('');
  const save = { onSuccess: (next: Rewards) => client.setQueryData(key, next) };
  const enter = useMutation({
    mutationFn: () => api('POST', `${PATH}/referral`, rewardsResponse, { code }),
    ...save,
  });
  const redeem = useMutation({
    mutationFn: (points: number) => api('POST', `${PATH}/redeem`, rewardsResponse, { points }),
    ...save,
  });
  if (!signedIn) return <Redirect href="/customer/account" />;
  return (
    <Screen
      title={t('rewards.title')}
      refresh={{ busy: rewards.isRefetching, go: () => void rewards.refetch() }}
    >
      <Loaded query={rewards} bones={<Bones of="row" count={4} />}>
        {({ credit, referral: r, points: p, history }) => (
          <>
            <Card tint={colors.orange} gap={4}>
              <Text v="small" color={colors.charcoal}>
                {t('rewards.credit')}
              </Text>
              <Text v="h1">{formatKsh(credit)}</Text>
              <Text v="small" color={colors.charcoal}>
                {t('rewards.creditNote')}
              </Text>
            </Card>
            {r.on && (
              <Card>
                <Text v="h3">{t('rewards.invite')}</Text>
                <Text v="small">
                  {t(r.theyGet ? 'rewards.inviteBoth' : 'rewards.inviteBody', {
                    you: formatKsh(r.youGet),
                    they: formatKsh(r.theyGet),
                    min: formatKsh(r.minimumOrder),
                  })}
                </Text>
                <Row>
                  <Text
                    accessibilityLabel={r.code.split('').join(' ')}
                    color={colors.charcoal}
                    style={{
                      flex: 1,
                      fontFamily: font.heavy,
                      fontSize: 24,
                      lineHeight: 30,
                      letterSpacing: 3,
                    }}
                  >
                    {r.code}
                  </Text>
                  <Button
                    small
                    icon={Share2}
                    label={t('rewards.share')}
                    onPress={() => void Share.share({ message: t('rewards.shareText', { code: r.code }) })}
                  />
                </Row>
                <Text v="small">{t('rewards.counts', { invited: r.invited, rewarded: r.rewarded })}</Text>
              </Card>
            )}
            {r.canEnterCode && (
              <Card>
                <Field
                  label={t('rewards.haveCode')}
                  value={code}
                  onChangeText={setCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={12}
                  error={enter.error ? message(enter.error) : undefined}
                />
                <Button
                  small
                  kind="outline"
                  label={t('basket.apply')}
                  disabled={code.trim().length < 4}
                  busy={enter.isPending}
                  onPress={() => enter.mutate()}
                />
              </Card>
            )}
            {enter.isSuccess && <Tip>{t('rewards.codeSaved')}</Tip>}
            {(p.on || p.balance > 0) && (
              <Card>
                <Text v="h3">{t('rewards.points', { n: p.balance })}</Text>
                <Text v="small">{t('rewards.pointsBody', { n: p.shillingsPerPoint })}</Text>
                {p.nextExpiry && <Text v="small">{t('rewards.expiry', { day: dayName(p.nextExpiry) })}</Text>}
                {p.balance >= p.minimumRedeem && p.balance > 0 ? (
                  <Button
                    small
                    kind="orange"
                    label={t('rewards.redeem', {
                      n: p.balance,
                      amount: formatKsh(p.balance * p.pointValue),
                    })}
                    busy={redeem.isPending}
                    onPress={() => redeem.mutate(p.balance)}
                  />
                ) : (
                  <Text v="small">{t('rewards.minimum', { n: p.minimumRedeem })}</Text>
                )}
                {redeem.error && <ErrorText>{message(redeem.error)}</ErrorText>}
              </Card>
            )}
            {history.length > 0 && (
              <Card>
                <Text v="h3">{t('rewards.history')}</Text>
                {history.map((h) => (
                  <View key={h.id}>
                    <Line
                      label={`${t(`rewards.kind.${h.kind}` as Key)} · ${dayName(h.at)}`}
                      value={`${h.change > 0 ? '+' : '−'} ${
                        h.unit === 'credit'
                          ? formatKsh(Math.abs(h.change))
                          : t('rewards.pts', { n: Math.abs(h.change) })
                      }`}
                    />
                  </View>
                ))}
              </Card>
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

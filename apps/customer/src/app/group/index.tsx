import { useSession } from '@kiosk/authentication';
import { api } from '@kiosk/api-client';
import { Button, Card, ErrorText, Field, Row, Screen, Text } from '@kiosk/ui';
import { message } from '@kiosk/ui/states';
import { groupResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSignIn } from '@/components/guest';
import { t } from '@/i18n';

/** Join a group order with the code a friend shared. Starting one happens in the shop itself. */
export default function JoinGroup() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn('/group');
  const [code, setCode] = useState('');
  const look = useMutation({
    mutationFn: () => api('GET', `/v1/customer/groups/${encodeURIComponent(code.trim())}`, groupResponse),
    onSuccess: (g) => router.push({ pathname: '/group/[code]', params: { code: g.code } }),
  });
  return (
    <Screen title={t('group.title')}>
      <Text>{t('group.intro')}</Text>
      <Text v="small">{t('group.how')}</Text>
      {signedIn ? (
        <Card>
          <Row style={{ alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field
                label={t('group.code')}
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={8}
              />
            </View>
            <Button
              kind="orange"
              label={t('group.join')}
              disabled={code.trim().length < 8}
              busy={look.isPending}
              onPress={() => look.mutate()}
            />
          </Row>
          {look.error && <ErrorText>{message(look.error)}</ErrorText>}
        </Card>
      ) : (
        <Button kind="orange" label={t('common.signIn')} onPress={signIn} />
      )}
    </Screen>
  );
}

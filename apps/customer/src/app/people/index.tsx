import { Button, Choice, IconButton, Row, Screen, Text } from '@kiosk/ui';
import { Pencil, Users } from '@kiosk/ui/icons';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { useSession } from '@kiosk/authentication';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useSignIn } from '@/components/guest';
import { t } from '@/i18n';
import { addressLine, useRecipients } from '@/lib/data';
import { usePlace } from '@/stores/place';

/** The people this customer orders for. Choosing one shows shops that deliver to them. */
export default function People() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn('/people');
  const people = useRecipients();
  const { recipientId, sendTo, toMe } = usePlace();
  if (!signedIn)
    return (
      <Screen title={t('people.title')}>
        <Notice icon={Users} title={t('people.guest')} action={{ label: t('common.signIn'), go: signIn }} />
      </Screen>
    );
  return (
    <Screen
      title={t('people.title')}
      footer={
        people.data?.on && (
          <Button kind="orange" label={t('people.add')} onPress={() => router.push('/people/new')} />
        )
      }
    >
      <Text v="small">{t(people.data?.on === false ? 'people.off' : 'people.intro')}</Text>
      <Loaded
        query={people}
        bones={<Bones of="row" />}
        isEmpty={(d) => !d.recipients.length}
        empty={<Notice icon={Users} title={t('people.none')} body={t('people.noneBody')} />}
      >
        {(d) => (
          <>
            {recipientId && (
              <Choice
                label={t('people.me')}
                on={false}
                onPress={() => {
                  toMe();
                  router.back();
                }}
              />
            )}
            {d.recipients.map((r) => (
              <Row key={r.id}>
                <View style={{ flex: 1 }}>
                  <Choice
                    label={`${r.name} · ${r.estate}`}
                    note={addressLine(r)}
                    on={r.id === recipientId}
                    onPress={() => {
                      sendTo(r);
                      router.back();
                    }}
                  />
                </View>
                <IconButton
                  icon={Pencil}
                  size={18}
                  label={t('address.edit', { label: r.name })}
                  onPress={() => router.push({ pathname: '/people/[id]', params: { id: r.id } })}
                />
              </Row>
            ))}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

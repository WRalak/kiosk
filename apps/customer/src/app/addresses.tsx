import { useRouter } from 'expo-router';
import { Gift, MapPin, Pencil } from '@kiosk/ui/icons';
import { useSignIn } from '@/components/guest';
import { Bones, Loaded, Notice } from '@kiosk/ui/states';
import { Button, Choice, IconButton, Row, Screen, Text } from '@kiosk/ui';
import { EstatePick } from '@kiosk/ui/place';
import { View } from 'react-native';
import { t } from '@/i18n';
import { addressLine, useAddresses, useChosenAddress, useRecipients } from '@/lib/data';
import { usePlace } from '@/stores/place';
import { useSession } from '@kiosk/authentication';

/** Pick where to deliver. Guests pick an estate, so they can still see what's nearby. */
export default function Addresses() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const addresses = useAddresses();
  const people = useRecipients().data;
  const { address: chosen, recipient, estate } = useChosenAddress();
  const choose = usePlace((s) => s.choose);

  if (!signedIn)
    return (
      <Screen title={t('address.guestTitle')} footer={<Button label={t('common.signIn')} onPress={signIn} />}>
        <Text>{t('address.guestBody')}</Text>
        <EstatePick
          value={estate}
          onPick={(estate) => {
            choose({ estate });
            router.back();
          }}
        />
      </Screen>
    );
  return (
    <Screen
      title={t('address.listTitle')}
      footer={<Button kind="orange" label={t('address.add')} onPress={() => router.push('/address/new')} />}
    >
      <Loaded
        query={addresses}
        bones={<Bones of="row" />}
        isEmpty={(d) => !d.addresses.length}
        empty={<Notice icon={MapPin} title={t('address.none')} body={t('address.noneBody')} />}
      >
        {(d) =>
          d.addresses.map((a) => (
            <Row key={a.id}>
              <View style={{ flex: 1 }}>
                <Choice
                  label={`${a.label} · ${a.estate}`}
                  note={addressLine(a)}
                  on={!recipient && a.id === chosen?.id}
                  onPress={() => {
                    choose({ estate: a.estate, addressId: a.id });
                    router.back();
                  }}
                />
              </View>
              <IconButton
                icon={Pencil}
                size={18}
                label={t('address.edit', { label: a.label })}
                onPress={() => router.push({ pathname: '/address/[id]', params: { id: a.id } })}
              />
            </Row>
          ))
        }
      </Loaded>
      {people?.on && (
        <Button
          kind="outline"
          icon={Gift}
          label={recipient ? t('people.sendingToName', { name: recipient.name }) : t('people.toOther')}
          // In place of this page, so choosing someone goes straight back to the shops.
          onPress={() => router.replace('/people')}
        />
      )}
    </Screen>
  );
}

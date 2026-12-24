import { ESTATES } from '@kiosk/shared-types';
import { useRouter } from 'expo-router';
import { MapPin, Pencil } from '@/components/icons';
import { useSignIn } from '@/components/guest';
import { Bones, Loaded, Notice } from '@/components/states';
import { Button, Chip, Chips, Choice, IconButton, Row, Screen, Text } from '@/components/ui';
import { View } from 'react-native';
import { t } from '@/i18n';
import { useAddresses, useChosenAddress } from '@/lib/data';
import { usePlace } from '@/stores/place';
import { useSession } from '@/stores/session';

/** Pick where to deliver. Guests pick an estate, so they can still see what's nearby. */
export default function Addresses() {
  const router = useRouter();
  const signedIn = useSession((s) => s.signedIn);
  const signIn = useSignIn();
  const addresses = useAddresses();
  const { address: chosen, estate } = useChosenAddress();
  const choose = usePlace((s) => s.choose);

  if (!signedIn)
    return (
      <Screen title={t('address.guestTitle')} footer={<Button label={t('common.signIn')} onPress={signIn} />}>
        <Text>{t('address.guestBody')}</Text>
        <Chips>
          {ESTATES.map((e) => (
            <Chip
              key={e}
              accent="orange"
              label={e}
              on={e === estate}
              onPress={() => {
                choose({ estate: e });
                router.back();
              }}
            />
          ))}
        </Chips>
      </Screen>
    );
  return (
    <Screen
      title={t('address.listTitle')}
      footer={
        <Button kind="orange" label={t('address.add')} onPress={() => router.push('/customer/address/new')} />
      }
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
                  note={`${a.building} · ${a.landmark}`}
                  on={a.id === chosen?.id}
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
                onPress={() => router.push({ pathname: '/customer/address/[id]', params: { id: a.id } })}
              />
            </Row>
          ))
        }
      </Loaded>
    </Screen>
  );
}

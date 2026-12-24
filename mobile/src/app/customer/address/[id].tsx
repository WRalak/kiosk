import { zodResolver } from '@hookform/resolvers/zod';
import { ESTATES } from '@kiosk/shared-types';
import { address, coordinates, okResponse } from '@kiosk/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MapPin, Navigation } from '@/components/icons';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { Bones, Loaded, message } from '@/components/states';
import {
  Button,
  Card,
  Chip,
  Chips,
  colors,
  Confirm,
  ErrorText,
  Field,
  Row,
  Screen,
  Text,
} from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useAddresses } from '@/lib/data';
import { useRoleKey } from '@/lib/query';
import { usePlace } from '@/stores/place';

const required = (min: number, max: number) => z.string().trim().min(min, t('address.required')).max(max);
const form = z.object({
  label: required(1, 40),
  estate: z.enum(ESTATES),
  landmark: required(3, 160),
  building: required(1, 120),
});
type Form = z.infer<typeof form>;
type Saved = z.output<typeof address>;

/** `/customer/address/new` adds one; any other id edits it. */
export default function AddressScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const addresses = useAddresses();
  if (id === 'new') return <AddressForm />;
  const saved = addresses.data?.addresses.find((a) => a.id === id);
  if (saved) return <AddressForm saved={saved} />;
  return (
    <Screen title={t('address.title')}>
      <Loaded query={addresses} bones={<Bones of="row" />} isEmpty={() => true} empty={null}>
        {() => null}
      </Loaded>
    </Screen>
  );
}

function AddressForm({ saved }: { saved?: Saved }) {
  const router = useRouter();
  const client = useQueryClient();
  const key = useRoleKey()('addresses');
  const place = usePlace();
  const [pin, setPin] = useState<z.infer<typeof coordinates>>();
  const [pinNote, setPinNote] = useState('');
  const [removing, setRemoving] = useState(false);
  const { control, handleSubmit } = useForm<Form>({
    resolver: zodResolver(form),
    defaultValues: {
      label: saved?.label ?? '',
      estate: saved?.estate ?? place.estate,
      landmark: saved?.landmark ?? '',
      building: saved?.building ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (values: Form) =>
      api(saved ? 'PUT' : 'POST', `/v1/customer/addresses${saved ? `/${saved.id}` : ''}`, address, {
        ...values,
        ...(pin && { location: pin }),
      }),
    onSuccess: async (a) => {
      await client.invalidateQueries({ queryKey: key });
      place.choose({ estate: a.estate, addressId: a.id });
      router.back();
    },
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/v1/customer/addresses/${saved!.id}`, okResponse),
    onSuccess: async () => {
      if (place.addressId === saved?.id) place.forget();
      await client.invalidateQueries({ queryKey: key });
      router.back();
    },
    onSettled: () => setRemoving(false),
  });
  /** The only place this app asks a customer for location, and only after a tap. */
  const locate = useMutation({
    mutationFn: async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setPinNote(t('address.pinDenied'));
      const { coords } = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const here = coordinates.safeParse({ lng: coords.longitude, lat: coords.latitude });
      if (!here.success) return setPinNote(t('address.pinFar'));
      setPin(here.data);
      setPinNote('');
    },
    onError: () => setPinNote(t('address.pinFailed')),
  });
  const input = (name: 'label' | 'landmark' | 'building', max: number, note?: string) => (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          label={t(`address.${name}`)}
          placeholder={t(`address.${name}Hint`)}
          note={note}
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          maxLength={max}
        />
      )}
    />
  );
  const error = save.error ?? remove.error;

  return (
    <Screen
      title={t('address.title')}
      footer={
        <Button
          kind="orange"
          label={t('address.save')}
          busy={save.isPending}
          onPress={handleSubmit((v) => save.mutate(v))}
        />
      }
    >
      {input('label', 40)}
      <Text v="label">{t('address.estate')}</Text>
      <Controller
        control={control}
        name="estate"
        render={({ field }) => (
          <Chips>
            {ESTATES.map((e) => (
              <Chip
                key={e}
                accent="orange"
                label={e}
                on={field.value === e}
                onPress={() => field.onChange(e)}
              />
            ))}
          </Chips>
        )}
      />
      {input('landmark', 160, t('address.landmarkNote'))}
      {input('building', 120)}
      <Card tint={colors.orangeTint}>
        <Row style={{ alignItems: 'flex-start' }}>
          <MapPin size={22} color={colors.orangeText} />
          <View style={{ flex: 1 }}>
            <Text v="strong">{t('address.pin')}</Text>
            <Text v="small">
              {pin || (saved?.hasLocation && !pinNote) ? t('address.pinned') : t('address.pinNote')}
            </Text>
          </View>
        </Row>
        <Button
          small
          kind="outline"
          icon={Navigation}
          label={t('address.useLocation')}
          busy={locate.isPending}
          onPress={() => locate.mutate()}
        />
        {pinNote !== '' && (
          <Text v="small" color={colors.charcoal} accessibilityLiveRegion="polite">
            {pinNote}
          </Text>
        )}
      </Card>
      {error && <ErrorText>{message(error)}</ErrorText>}
      {saved && (
        <>
          <Button kind="quiet" label={t('address.delete')} onPress={() => setRemoving(true)} />
          <Confirm
            open={removing}
            title={t('address.deleteTitle', { label: saved.label })}
            body={t('address.deleteBody')}
            yes={t('address.delete')}
            busy={remove.isPending}
            onYes={() => remove.mutate()}
            onClose={() => setRemoving(false)}
          />
        </>
      )}
    </Screen>
  );
}

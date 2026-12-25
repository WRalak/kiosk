import { zodResolver } from '@hookform/resolvers/zod';
import { here } from '@kiosk/shared-types';
import { Button, Card, Chip, Chips, Choice, colors, ErrorText, Field, Row, Screen, Text } from '@kiosk/ui';
import { MapPin, Navigation } from '@kiosk/ui/icons';
import { EstatePick } from '@kiosk/ui/place';
import { message } from '@kiosk/ui/states';
import { formatPhone } from '@kiosk/utilities';
import { coordinates, normalisePhone, recipientPhone, type RecipientBody } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { View, type TextInputProps } from 'react-native';
import { z } from 'zod';
import { t } from '@/i18n';
import { zoneAt } from '@kiosk/api-client/market';
import { readPin, type Pin } from '@/lib/pin';

const required = (min: number, max: number) => z.string().trim().min(min, t('address.required')).max(max);
const phone = z
  .string()
  .trim()
  .max(17)
  .refine((v) => normalisePhone(v), { error: () => here().phone.hint })
  .refine((v) => recipientPhone.safeParse(v).success, { error: () => t('person.realNumber') });
const form = z.object({
  name: required(2, 60),
  phone,
  altPhone: z.union([z.literal(''), phone]),
  estate: required(2, 60),
  landmark: required(3, 160),
  street: z.string().trim().max(120),
  building: z.string().trim().max(120),
  house: z.string().trim().max(60),
  directions: z.string().trim().max(300),
});
type Form = z.infer<typeof form>;
type Saved = { [K in keyof Form]?: string | null } & { hasPin?: boolean };
const HINTS = [
  'address.near',
  'address.opposite',
  'address.behind',
  'address.nextTo',
  'address.market',
] as const;

/** Who receives an order and how to find them. `estateFixed` is for an order that already has its delivery price. */
export function PersonForm({
  title,
  saved,
  estateFixed = false,
  askKeep = false,
  save,
  busy,
  error,
  onSave,
  children,
}: {
  title: string;
  saved: Saved;
  estateFixed?: boolean;
  askKeep?: boolean;
  save: string;
  busy: boolean;
  error: Error | null;
  onSave: (person: RecipientBody) => void;
  children?: ReactNode;
}) {
  const [pin, setPin] = useState<Pin>();
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [keep, setKeep] = useState(true);
  const { control, handleSubmit, setValue } = useForm<Form>({
    resolver: zodResolver(form),
    defaultValues: {
      name: saved.name ?? '',
      phone: saved.phone ? formatPhone(saved.phone) : '',
      altPhone: saved.altPhone ? formatPhone(saved.altPhone) : '',
      estate: saved.estate ?? '',
      landmark: saved.landmark ?? '',
      street: saved.street ?? '',
      building: saved.building ?? '',
      house: saved.house ?? '',
      directions: saved.directions ?? '',
    },
  });
  /** Only after a tap, and only useful to somebody standing at the recipient's door. */
  const locate = useMutation({
    mutationFn: async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setNote(t('address.pinDenied'));
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const at = coordinates.safeParse({ lng: coords.longitude, lat: coords.latitude });
      if (!at.success) return setNote(t('address.pinFar'));
      setPin(at.data);
      setNote('');
    },
    onError: () => setNote(t('address.pinFailed')),
  });
  const paste = (text: string) => {
    setLink(text);
    const found = readPin(text);
    if (found) setPin(found);
    setNote(text.trim() && !found ? t('person.linkUnread') : '');
  };
  const input = (
    name: Exclude<keyof Form, 'estate'>,
    label: string,
    max: number,
    extra: Partial<TextInputProps> & { note?: string } = {},
  ) => (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          label={label}
          value={field.value}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
          maxLength={max}
          {...extra}
        />
      )}
    />
  );
  const zone = zoneAt(useWatch({ control, name: 'estate' }));
  return (
    <Screen
      title={title}
      footer={
        <>
          {error && !busy && <ErrorText>{message(error)}</ErrorText>}
          <Button
            kind="orange"
            label={save}
            busy={busy}
            onPress={handleSubmit((v) => onSave({ ...v, keep, ...(pin && { location: pin }) }))}
          />
        </>
      }
    >
      <Text v="h3">{t('person.who')}</Text>
      {input('name', t('person.name'), 60, { autoComplete: 'off', placeholder: 'Juma Otieno' })}
      {input('phone', t('person.phone'), 17, {
        keyboardType: 'phone-pad',
        placeholder: t('address.phoneHint'),
        note: t('person.phoneNote'),
      })}
      {input('altPhone', t('person.altPhone'), 17, { keyboardType: 'phone-pad' })}
      <Text v="h3">{t('person.where')}</Text>
      {estateFixed ? (
        <Text v="small">{t('person.estateFixed', { estate: saved.estate ?? '' })}</Text>
      ) : (
        <Controller
          control={control}
          name="estate"
          render={({ field, fieldState }) => (
            <EstatePick
              label={t('address.estate')}
              value={field.value}
              onPick={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
      )}
      {zone && <Text v="small">{[zone.city, zone.region, here().name].join(', ')}</Text>}
      {input('landmark', t('address.landmark'), 160, {
        placeholder: t('address.landmarkHint'),
        note: t('address.landmarkNote'),
      })}
      <Chips>
        {HINTS.map((key) => (
          <Chip key={key} label={t(key)} onPress={() => setValue('landmark', `${t(key)} `)} />
        ))}
      </Chips>
      {input('street', t('address.street'), 120, { placeholder: t('address.streetHint') })}
      {input('building', t('person.building'), 120)}
      {input('house', t('address.house'), 60, { placeholder: t('address.houseHint') })}
      {input('directions', t('address.directions'), 300, {
        multiline: true,
        placeholder: t('address.directionsHint'),
      })}
      <Card tint={colors.orangeTint}>
        <Row style={{ alignItems: 'flex-start' }}>
          <MapPin size={22} color={colors.orangeText} />
          <View style={{ flex: 1 }}>
            <Text v="strong">{t('person.pin')}</Text>
            <Text v="small">{pin || (saved.hasPin && !note) ? t('person.pinned') : t('person.pinNote')}</Text>
          </View>
        </Row>
        <Field
          label={t('person.link')}
          value={link}
          onChangeText={paste}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={600}
        />
        <Button
          small
          kind="outline"
          icon={Navigation}
          label={t('person.imThere')}
          busy={locate.isPending}
          onPress={() => locate.mutate()}
        />
        {note !== '' && (
          <Text v="small" color={colors.charcoal} accessibilityLiveRegion="polite">
            {note}
          </Text>
        )}
      </Card>
      {askKeep && (
        <Choice
          many
          label={t('person.keep')}
          note={t('person.keepNote')}
          on={keep}
          onPress={() => setKeep(!keep)}
        />
      )}
      {children}
    </Screen>
  );
}

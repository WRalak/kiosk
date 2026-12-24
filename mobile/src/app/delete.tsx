import { formatPhone } from '@kiosk/utilities';
import { deleteAccountResponse, normalisePhone } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { message } from '@/components/states';
import { Button, Card, colors, ErrorText, Field, Screen, Text } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { leave } from '@/lib/query';
import { useBasket } from '@/stores/basket';
import { usePlace } from '@/stores/place';
import { useSession } from '@/stores/session';

export default function DeleteAccount() {
  const router = useRouter();
  const { signedIn, me } = useSession();
  const [phone, setPhone] = useState('');
  const matches = me && normalisePhone(phone) === me.phone;
  const remove = useMutation({
    mutationFn: () => api('DELETE', '/v1/me', deleteAccountResponse, { confirmPhone: phone }),
    onSuccess: async () => {
      router.dismissAll();
      router.replace('/deleted');
      useBasket.getState().clear();
      usePlace.getState().forget();
      await leave();
    },
  });
  if (!me || (!signedIn && !remove.isSuccess)) return remove.isSuccess ? null : <Redirect href="/" />;
  return (
    <Screen
      title={t('delete.title')}
      footer={
        <Button
          kind="red"
          label={t('delete.button')}
          disabled={!matches}
          busy={remove.isPending}
          onPress={() => remove.mutate()}
        />
      }
    >
      <Text v="h2">{t('delete.heading')}</Text>
      <Text color={colors.charcoal}>{t('delete.body', { phone: formatPhone(me.phone) })}</Text>
      <Card gap={6}>
        {([1, 2, 3, 4, 5] as const).map((n) => (
          <Text key={n} v="small" color={colors.charcoal}>
            {`• ${t(`delete.point${n}`)}`}
          </Text>
        ))}
      </Card>
      <Field
        label={t('delete.confirm')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        maxLength={17}
      />
      {remove.error && <ErrorText>{message(remove.error)}</ErrorText>}
    </Screen>
  );
}

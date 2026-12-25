import { zodResolver } from '@hookform/resolvers/zod';
import { meResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { message } from '@kiosk/ui/states';
import { Button, ErrorText, Field, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Logo } from '@kiosk/ui/logo';
import { roleColors } from '@kiosk/design-tokens';
import { api } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { useSession } from '..';

const form = z.object({
  name: z.string().trim().min(2, t('profile.nameInvalid')).max(80),
  email: z.union([z.literal(''), z.email(t('profile.emailInvalid')).max(254)]),
});

/** The last step of signing up, and also where a name or email is changed later (`?edit=1`). */
export default function Profile({
  next,
}: {
  /** Where to go once signed in and named. */
  next: () => Href;
}) {
  const router = useRouter();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const { me, setMe } = useSession();
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(form),
    defaultValues: { name: me?.name ?? '', email: me?.email ?? '' },
  });
  const save = useMutation({
    mutationFn: async (values: z.infer<typeof form>) => {
      setMe(await api('PATCH', '/v1/me', meResponse, values));
      return edit ? null : next();
    },
    onSuccess: (page) => (page ? router.replace(page) : router.back()),
  });
  return (
    <Screen
      title=""
      back={Boolean(edit)}
      footer={
        <Button
          kind={roleColors[APP].button}
          label={t('common.continue')}
          busy={save.isPending}
          onPress={handleSubmit((v) => save.mutate(v))}
        />
      }
    >
      {!edit && <Logo size={48} />}
      <Text v="h1">{t('profile.title')}</Text>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <Field
            label={t('profile.name')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoComplete="name"
            autoCapitalize="words"
            maxLength={80}
          />
        )}
      />
      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <Field
            label={t('profile.email')}
            placeholder={t('profile.emailHint')}
            value={field.value}
            onChangeText={(v) => field.onChange(v.trim())}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
        )}
      />
      {save.error && <ErrorText>{message(save.error)}</ErrorText>}
      {!edit && <Text v="tiny">{t('profile.terms')}</Text>}
    </Screen>
  );
}

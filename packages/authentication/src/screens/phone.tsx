import { COUNTRIES, OTP_RESEND_SECONDS } from '@kiosk/shared-types';
import { normalisePhone, requestOtpResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Lock } from '@kiosk/ui/icons';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { message } from '@kiosk/ui/states';
import { Button, Card, colors, ErrorText, font, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Logo } from '@kiosk/ui/logo';
import { roleColors } from '@kiosk/design-tokens';
import { api, ApiError } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { useMarket } from '@kiosk/api-client/market';
import { useSettings } from '@kiosk/api-client/settings';
import { Pick } from '@kiosk/ui/form';

export default function Phone() {
  const router = useRouter();
  const { open } = useMarket();
  const { country: code, set } = useSettings();
  const country = COUNTRIES[code];
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState(false);
  const send = useMutation({
    mutationFn: (phone: string) => api('POST', '/v1/auth/otp', requestOtpResponse, { phone }),
    onSuccess: (sent) =>
      router.push({ pathname: '/auth/otp', params: { phone: sent.phone, wait: sent.resendAfter } }),
  });
  const submit = () => {
    const phone = normalisePhone(input);
    setInvalid(!phone);
    if (phone)
      send.mutate(phone, {
        // A code sent moments ago still works, so go and enter it.
        onError: (e) => {
          if (e instanceof ApiError && e.status === 429 && (e.retryAfter ?? 99) <= OTP_RESEND_SECONDS)
            router.push({ pathname: '/auth/otp', params: { phone, wait: e.retryAfter ?? 30 } });
        },
      });
  };
  return (
    <Screen
      title=""
      footer={
        <Button
          kind={roleColors[APP].button}
          label={t('phone.send')}
          onPress={submit}
          busy={send.isPending}
          disabled={!input}
        />
      }
    >
      <Logo size={48} />
      <Text v="h1">{t('phone.title')}</Text>
      <Text>{t('phone.intro')}</Text>
      {/* Only once KIOSK has opened somewhere else. */}
      {open.length > 1 && (
        <Pick
          label={t('country.title')}
          options={open.map((key) => ({ key, label: COUNTRIES[key].name }))}
          on={[code]}
          onPick={(country) => set({ country })}
        />
      )}
      <View style={{ gap: 6 }}>
        <Text v="label">{t('phone.label')}</Text>
        <Row
          style={{
            minHeight: 56,
            borderWidth: 2,
            borderColor: invalid ? colors.red : colors.charcoal,
            borderRadius: 16,
            paddingHorizontal: 14,
            backgroundColor: colors.white,
          }}
        >
          <Text v="strong" style={{ fontSize: 16 }}>
            {`+${country.phone.prefix}`}
          </Text>
          <View style={{ width: 1, height: 24, backgroundColor: colors.line }} />
          <TextInput
            accessibilityLabel={t('phone.label')}
            autoFocus
            value={input}
            onChangeText={(v) => {
              setInput(v);
              setInvalid(false);
            }}
            onSubmitEditing={submit}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={17}
            placeholder={country.phone.example}
            placeholderTextColor={colors.muted}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 52,
              // Browsers ignore the width unless the style is set too.
              outlineStyle: 'solid',
              outlineWidth: 0,
              fontFamily: font.semibold,
              fontSize: 18,
              color: colors.charcoal,
            }}
          />
        </Row>
        {invalid && <ErrorText>{t('phone.invalid', { hint: country.phone.hint })}</ErrorText>}
        {send.error && !send.isPending && <ErrorText>{message(send.error)}</ErrorText>}
      </View>
      <Card tint={colors.greenTint}>
        <Row style={{ alignItems: 'flex-start' }}>
          <Lock size={18} color={colors.greenDark} />
          <Text v="small" style={{ flex: 1 }}>
            {t('phone.privacy')}
          </Text>
        </Row>
      </Card>
    </Screen>
  );
}

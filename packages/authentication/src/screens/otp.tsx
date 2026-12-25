import { OTP_RESEND_SECONDS } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { requestOtpResponse, verifyOtpResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, TextInput, View, type TextInputInstance } from 'react-native';
import { message } from '@kiosk/ui/states';
import { Button, colors, ErrorText, Row, Screen, Text } from '@kiosk/ui';
import { t } from '@kiosk/ui/i18n';
import { Logo } from '@kiosk/ui/logo';
import { roleColors } from '@kiosk/design-tokens';
import { api } from '@kiosk/api-client';
import { APP } from '@kiosk/api-client/config';
import { queryClient } from '@kiosk/api-client/query';
import { useSession } from '..';

const LENGTH = 6;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function useCountdown(seconds: number) {
  const [until, setUntil] = useState(() => Date.now() + seconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return {
    left: Math.max(0, Math.ceil((until - now) / 1000)),
    restart: (s: number) => setUntil(Date.now() + s * 1000),
  };
}

export default function Otp({
  next,
}: {
  /** Where to go once signed in and named. */
  next: () => Href;
}) {
  const router = useRouter();
  const { phone = '', wait } = useLocalSearchParams<{ phone: string; wait?: string }>();
  const [code, setCode] = useState('');
  const input = useRef<TextInputInstance>(null);
  const timer = useCountdown(Number(wait) || OTP_RESEND_SECONDS);

  const verify = useMutation({
    mutationFn: async (value: string) => {
      const result = await api('POST', '/v1/auth/verify', verifyOtpResponse, {
        phone,
        code: value,
        device: Platform.OS,
        app: APP,
      });
      queryClient.clear();
      await useSession.getState().signIn(result, result.me);
      return result.me.name ? next() : ('/auth/profile' as const);
    },
    onSuccess: (page) => {
      router.dismissAll();
      router.replace(page);
    },
    onError: () => {
      setCode('');
      input.current?.focus();
    },
  });
  const resend = useMutation({
    mutationFn: () => api('POST', '/v1/auth/otp', requestOtpResponse, { phone }),
    onSuccess: (r) => timer.restart(r.resendAfter),
  });
  const enter = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, LENGTH);
    setCode(digits);
    if (digits.length === LENGTH && !verify.isPending) verify.mutate(digits);
  };
  const error = verify.error ?? resend.error;

  return (
    <Screen
      title=""
      footer={
        <Button
          kind={roleColors[APP].button}
          label={t('otp.verify')}
          onPress={() => verify.mutate(code)}
          busy={verify.isPending}
          disabled={code.length < LENGTH}
        />
      }
    >
      <Logo size={48} />
      <Text v="h1">{t('otp.title')}</Text>
      <Row gap={4} style={{ flexWrap: 'wrap' }}>
        <Text>{t('otp.sentTo', { phone: formatPhone(phone) })}</Text>
        <Pressable accessibilityRole="button" hitSlop={14} onPress={() => router.back()}>
          <Text bold color={colors.charcoal}>
            {t('common.change')}
          </Text>
        </Pressable>
      </Row>
      <View>
        <Row gap={8}>
          {Array.from({ length: LENGTH }, (_, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: 58,
                borderRadius: 14,
                borderWidth: 2,
                borderColor: i <= code.length - 1 ? colors.charcoal : colors.line,
                backgroundColor: colors.white,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text v="h2">{code[i] ?? ''}</Text>
            </View>
          ))}
        </Row>
        {/* One real input over the boxes, so SMS autofill, paste and screen readers all work. */}
        <TextInput
          ref={input}
          accessibilityLabel={t('otp.label')}
          autoFocus
          value={code}
          onChangeText={enter}
          editable={!verify.isPending}
          keyboardType="number-pad"
          autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
          textContentType="oneTimeCode"
          maxLength={LENGTH}
          caretHidden
          style={{ position: 'absolute', inset: 0, opacity: 0.02, fontSize: 24 }}
        />
      </View>
      {error && !verify.isPending && <ErrorText>{message(error)}</ErrorText>}
      {timer.left > 0 ? (
        <Text v="small">{t('otp.resendIn', { time: mmss(timer.left) })}</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          disabled={resend.isPending}
          onPress={() => resend.mutate()}
          style={{ alignSelf: 'flex-start' }}
        >
          <Text v="small" bold color={colors.charcoal}>
            {t('otp.resend')}
          </Text>
        </Pressable>
      )}
    </Screen>
  );
}

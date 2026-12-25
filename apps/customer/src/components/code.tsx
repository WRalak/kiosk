import { api } from '@kiosk/api-client';
import { Button, ErrorText, Field, Sheet, Text } from '@kiosk/ui';
import { message } from '@kiosk/ui/states';
import { formatPhone } from '@kiosk/utilities';
import { confirmCodeResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { t } from '@/i18n';

/**
 * Asks for a code sent to the buyer's own phone, when the server wants to be sure it is them. Mounted only while it is
 * needed, so opening it is what sends the code.
 */
export function CodeSheet({
  busy,
  error,
  onCode,
  onClose,
}: {
  busy: boolean;
  error: Error | null;
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const { mutate: send, ...sent } = useMutation({
    mutationFn: () => api('POST', '/v1/customer/confirm-code', confirmCodeResponse),
  });
  useEffect(() => send(), [send]);
  const [wait, setWait] = useState(0);
  const after = sent.data?.resendAfter;
  const at = sent.submittedAt;
  useEffect(() => {
    if (!after) return;
    const tick = () => setWait(Math.max(0, Math.ceil(after - (Date.now() - at) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [after, at]);
  return (
    <Sheet open title={t('code.title')} onClose={onClose}>
      <Text>{t('code.body')}</Text>
      {sent.data && <Text v="small">{t('code.sent', { phone: formatPhone(sent.data.phone) })}</Text>}
      <Field
        label={t('code.label')}
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
      />
      {(error ?? sent.error) && <ErrorText>{message(error ?? sent.error)}</ErrorText>}
      <Button
        kind="orange"
        label={t('code.confirm')}
        busy={busy}
        disabled={code.length < 6}
        onPress={() => onCode(code)}
      />
      <Button
        kind="quiet"
        label={wait ? t('code.wait', { n: wait }) : t('code.again')}
        busy={sent.isPending}
        disabled={wait > 0}
        onPress={() => send()}
      />
    </Sheet>
  );
}

import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import { useSession } from '@kiosk/authentication';
import { here } from '@kiosk/shared-types';
import { Button, Card, colors, ErrorText, Field, Row, Screen, Sheet, Text, Tip } from '@kiosk/ui';
import { MessageCircle, Phone, Shield, Siren } from '@kiosk/ui/icons';
import { shareOnWhatsApp } from '@kiosk/ui/share';
import { message } from '@kiosk/ui/states';
import { formatPhone } from '@kiosk/utilities';
import { whereAmI } from '@kiosk/utilities/location';
import { normalisePhone, riderResponse, sosBody, sosResponse, type SosBody } from '@kiosk/validation';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { t } from '@/i18n';
import { useRider } from '@/lib/work';

const WHAT = sosBody.shape.what.options;

/** Help first, everything else below it. The phone calls work with no data and no KIOSK server. */
export default function Safety() {
  const rider = useRider().data;
  const me = useSession((s) => s.me);
  const [asking, setAsking] = useState(false);
  const help = useAct(
    async (what: SosBody['what']) => {
      // Never holds up the call for help: a few seconds, then it goes without a position.
      const found = await Promise.race([
        whereAmI().catch(() => null),
        new Promise<null>((done) => setTimeout(() => done(null), 4_000)),
      ]);
      return api('POST', '/v1/rider/sos', sosResponse, {
        what,
        ...(found && 'at' in found && { location: found.at }),
      });
    },
    [],
    () => setAsking(false),
  );
  const share = useAct(async () => {
    const found = await whereAmI();
    if ('problem' in found) throw new Error(t('address.pinDenied'));
    const link = `https://maps.google.com/?q=${found.at.lat},${found.at.lng}`;
    await shareOnWhatsApp(t('safety.shareText', { name: me?.name ?? '', link }));
  }, []);
  return (
    <Screen title={t('safety.title')}>
      <Card tint={colors.redTint}>
        <Text v="h3">{t('safety.need')}</Text>
        <Text v="small" color={colors.charcoal}>
          {t('safety.needBody')}
        </Text>
        <Button
          kind="red"
          icon={Siren}
          label={t('safety.ask')}
          onPress={() => {
            help.reset();
            setAsking(true);
          }}
        />
        <Row>
          {here().emergency.map((number) => (
            <Button
              key={number}
              kind="outline"
              icon={Phone}
              style={{ flex: 1 }}
              label={t('safety.call', { number })}
              onPress={() => void Linking.openURL(`tel:${number}`)}
            />
          ))}
        </Row>
      </Card>
      {help.data && (
        <Tip icon={Shield} tint={colors.greenTint}>
          {t(help.data.contactTold ? 'safety.sentBoth' : 'safety.sent')}
        </Tip>
      )}
      <Button
        kind="outline"
        icon={MessageCircle}
        label={t('safety.share')}
        busy={share.isPending}
        onPress={() => share.mutate()}
      />
      {share.error && <ErrorText>{message(share.error)}</ErrorText>}
      {rider && <Contact key={rider.emergency?.phone ?? ''} saved={rider.emergency} />}
      <Card>
        <Text v="h3">{t('safety.tips')}</Text>
        {(['safety.tip1', 'safety.tip2', 'safety.tip3', 'safety.tip4'] as const).map((key) => (
          <Text key={key} v="small">{`• ${t(key)}`}</Text>
        ))}
      </Card>
      <Sheet open={asking} onClose={() => setAsking(false)} title={t('safety.what')}>
        <Text v="small">{t('safety.whatNote')}</Text>
        {WHAT.map((what) => (
          <Button
            key={what}
            kind={what === 'breakdown' || what === 'other' ? 'outline' : 'red'}
            label={t(`safety.${what}`)}
            busy={help.isPending && help.variables === what}
            disabled={help.isPending}
            onPress={() => help.mutate(what)}
          />
        ))}
        {help.error && <ErrorText>{`${message(help.error)} ${t('safety.failed')}`}</ErrorText>}
      </Sheet>
    </Screen>
  );
}

function Contact({ saved }: { saved: { name: string; phone: string } | null }) {
  const [name, setName] = useState(saved?.name ?? '');
  const [phone, setPhone] = useState(saved ? formatPhone(saved.phone) : '');
  const good = normalisePhone(phone);
  const save = useAct(
    () => api('PUT', '/v1/rider/emergency-contact', riderResponse, { name: name.trim(), phone }),
    ['rider'],
  );
  return (
    <Card>
      <Text v="h3">{t('safety.contact')}</Text>
      <Text v="small">{t('safety.contactNote')}</Text>
      <View style={{ gap: 12 }}>
        <Field label={t('safety.name')} value={name} onChangeText={setName} maxLength={60} />
        <Field
          label={t('safety.phone')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          maxLength={17}
          error={phone.length > 8 && !good ? here().phone.hint : undefined}
        />
      </View>
      {save.error && <ErrorText>{message(save.error)}</ErrorText>}
      <Button
        small
        label={t(save.isSuccess ? 'safety.saved' : 'safety.save')}
        disabled={!good || name.trim().length < 2}
        busy={save.isPending}
        onPress={() => save.mutate()}
      />
    </Card>
  );
}

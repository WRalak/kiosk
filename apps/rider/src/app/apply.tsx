import { useSession } from '@kiosk/authentication';
import { RegistrationForms, type Filling, type Page } from '@kiosk/authentication/registration';
import { hasMotor, VEHICLES, WALK_KM } from '@kiosk/shared-types';
import { colors, Field, Text, Tip } from '@kiosk/ui';
import { DocumentCard } from '@kiosk/ui/documents';
import { Pick, toggle } from '@kiosk/ui/form';
import { EstatePick } from '@kiosk/ui/place';
import { formatPhone } from '@kiosk/utilities';
import { neededDocuments, type RegistrationForm } from '@kiosk/validation';
import { useLocalSearchParams } from 'expo-router';
import { t } from '@/i18n';

type Of = { f: Filling };
type Typed =
  'emergencyName' | 'emergencyPhone' | 'kinName' | 'kinPhone' | 'kinRelation' | 'payName' | 'payPhone';
const Box = ({ f, of }: Of & { of: Typed }) => (
  <Field
    label={t(`reg.${of}`)}
    value={f.form[of] ?? ''}
    onChangeText={(v) => f.put({ [of]: v })}
    error={f.error(of)}
    keyboardType={of.endsWith('Phone') ? 'phone-pad' : 'default'}
    maxLength={of.endsWith('Phone') ? 17 : 80}
  />
);
const motor = (form: RegistrationForm) => hasMotor(form.vehicle ?? 'motorbike');

function You({ f }: Of) {
  return (
    <>
      <Field
        label={t('reg.legalName')}
        note={t('reg.asOnId')}
        value={f.form.legalName ?? ''}
        onChangeText={(legalName) => f.put({ legalName })}
        error={f.error('legalName')}
        autoComplete="name"
        maxLength={80}
      />
      <Field
        label={t('reg.idNumber')}
        note={f.idEnds ? t('reg.idKept', { ends: f.idEnds }) : t('reg.idNote')}
        value={f.idNumber}
        onChangeText={f.setId}
        error={f.error('idNumber')}
        keyboardType="number-pad"
        maxLength={20}
      />
      <Field
        label={t('reg.emailOptional')}
        value={f.form.email ?? ''}
        onChangeText={(email) => f.put({ email: email.trim() })}
        error={f.error('email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={254}
      />
      <Tip>{t('apply.riderPay')}</Tip>
    </>
  );
}

function Where({ f }: Of) {
  const areas = f.form.areas ?? [];
  return (
    <>
      <EstatePick
        accent="green"
        label={t('reg.livesIn')}
        value={f.form.estate}
        // Most people work around where they live, so that is a good start.
        onPick={(estate) => f.put({ estate, ...(!areas.length && { areas: [estate] }) })}
        error={f.error('estate')}
      />
      <Field
        label={t('reg.home')}
        placeholder={t('reg.homeHint')}
        value={f.form.home ?? ''}
        onChangeText={(home) => f.put({ home })}
        error={f.error('home')}
        maxLength={160}
      />
      <EstatePick
        accent="green"
        label={t('reg.areasPick', { n: areas.length })}
        value={areas}
        onPick={(estate) => f.put({ areas: toggle(areas, estate) })}
        error={f.error('areas')}
      />
      <Text v="tiny">{t('reg.areasNote')}</Text>
    </>
  );
}

function Transport({ f }: Of) {
  const vehicle = f.form.vehicle ?? 'motorbike';
  return (
    <>
      <Pick
        accent="green"
        label={t('reg.vehicle')}
        options={VEHICLES.map((key) => ({ key, label: t(`vehicle.${key}`) }))}
        on={[vehicle]}
        onPick={(key) => f.put({ vehicle: key })}
        error={f.error('vehicle')}
      />
      {motor(f.form) ? (
        <>
          <Field
            label={t('apply.plate')}
            placeholder="KMFA 123B"
            value={f.form.plate ?? ''}
            onChangeText={(plate) => f.put({ plate })}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={9}
            error={f.error('plate')}
          />
          <Field
            label={t('reg.model')}
            placeholder={t('reg.modelHint')}
            value={f.form.model ?? ''}
            onChangeText={(model) => f.put({ model })}
            error={f.error('model')}
            maxLength={60}
          />
        </>
      ) : (
        <Tip>{t(vehicle === 'on_foot' ? 'reg.onFoot' : 'reg.noMotor', { km: WALK_KM })}</Tip>
      )}
    </>
  );
}

function People({ f }: Of) {
  return (
    <>
      <Text v="h3">{t('reg.payTitle')}</Text>
      <Text>{t('reg.payNote')}</Text>
      <Box f={f} of="payName" />
      <Box f={f} of="payPhone" />
      <Text v="h3">{t('reg.emergencyTitle')}</Text>
      <Text>{t('reg.emergencyNote')}</Text>
      <Box f={f} of="emergencyName" />
      <Box f={f} of="emergencyPhone" />
      <Text v="h3">{t('reg.kinTitle')}</Text>
      <Box f={f} of="kinName" />
      <Box f={f} of="kinPhone" />
      <Box f={f} of="kinRelation" />
    </>
  );
}

function Papers({ f }: Of) {
  return (
    <>
      {[...neededDocuments('rider', f.form), ...(motor(f.form) ? (['logbook'] as const) : [])].map((type) => (
        <DocumentCard
          key={type}
          type={type}
          sent={f.sent[type]}
          onFile={f.onFile(type)}
          optional={type === 'logbook'}
          error={f.error(type)}
          onSent={(file) => f.setSent(type, file)}
        />
      ))}
    </>
  );
}

const PAGES: Page[] = [
  {
    title: t('reg.page.you'),
    needs: () => ['legalName', 'idNumber', 'email'],
    body: (f) => <You f={f} />,
  },
  {
    title: t('reg.page.where'),
    needs: () => ['estate', 'home', 'areas'],
    body: (f) => <Where f={f} />,
  },
  {
    title: t('reg.page.transport'),
    needs: (f) => ['vehicle', ...(motor(f.form) ? (['plate', 'model'] as const) : [])],
    body: (f) => <Transport f={f} />,
  },
  {
    title: t('reg.page.people'),
    needs: () => [
      'payName',
      'payPhone',
      'emergencyName',
      'emergencyPhone',
      'kinName',
      'kinPhone',
      'kinRelation',
    ],
    body: (f) => <People f={f} />,
  },
  {
    title: t('apply.ride1'),
    intro: t('apply.docsIntro'),
    needs: (f) => neededDocuments('rider', f.form),
    body: (f) => <Papers f={f} />,
  },
];

/** Registering as a rider, and later changing what KIOSK checked. */
export default function ApplyRider() {
  const me = useSession((s) => s.me);
  const change = useLocalSearchParams<{ kind?: string }>().kind === 'change';
  return (
    <RegistrationForms
      kind={change ? 'change' : 'registration'}
      title={t(change ? 'reg.changeDetails' : 'apply.rider')}
      accent={{ bar: colors.green, button: 'green' }}
      pages={PAGES}
      defaults={{
        legalName: me?.name ?? '',
        email: me?.email ?? '',
        vehicle: 'motorbike',
        areas: [],
        payName: me?.name ?? '',
        payPhone: me ? formatPhone(me.phone) : '',
      }}
    />
  );
}

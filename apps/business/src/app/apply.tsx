import { zoneAt, useMarket } from '@kiosk/api-client/market';
import { useSession } from '@kiosk/authentication';
import { RegistrationForms, type Filling, type Page } from '@kiosk/authentication/registration';
import { DELIVERY_MODES } from '@kiosk/shared-types';
import { colors, Field, Row, Text, Tip } from '@kiosk/ui';
import { categoryName } from '@kiosk/ui/category';
import { DocumentCard } from '@kiosk/ui/documents';
import { Pick, toggle } from '@kiosk/ui/form';
import { IdCard } from '@kiosk/ui/icons';
import { PinPick } from '@kiosk/ui/pin-pick';
import { EstatePick } from '@kiosk/ui/place';
import { formatPhone } from '@kiosk/utilities';
import { neededDocuments } from '@kiosk/validation';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { t } from '@/i18n';

type Of = { f: Filling };

function Owner({ f }: Of) {
  return (
    <>
      <Field
        label={t('reg.ownerName')}
        note={t('reg.asOnId')}
        value={f.form.ownerName ?? ''}
        onChangeText={(ownerName) => f.put({ ownerName })}
        error={f.error('ownerName')}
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
        label={t('reg.mpesaPhone')}
        note={t('reg.mpesaNote')}
        value={f.form.mpesaPhone ?? ''}
        onChangeText={(mpesaPhone) => f.put({ mpesaPhone })}
        error={f.error('mpesaPhone')}
        keyboardType="phone-pad"
        maxLength={17}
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
      <Text v="h3">{t('reg.altTitle')}</Text>
      <Text>{t('reg.altNote')}</Text>
      <Field
        label={t('reg.altName')}
        value={f.form.altName ?? ''}
        onChangeText={(altName) => f.put({ altName })}
        error={f.error('altName')}
        maxLength={80}
      />
      <Field
        label={t('reg.altPhone')}
        value={f.form.altPhone ?? ''}
        onChangeText={(altPhone) => f.put({ altPhone })}
        error={f.error('altPhone')}
        keyboardType="phone-pad"
        maxLength={17}
      />
    </>
  );
}

function Shop({ f }: Of) {
  const { categories, categoryList } = useMarket();
  const { category } = f.form;
  const kinds = categoryList.filter((c) => c.parent && c.parent === category);
  return (
    <>
      <Field
        label={t('apply.name')}
        value={f.form.name ?? ''}
        onChangeText={(name) => f.put({ name })}
        error={f.error('name')}
        maxLength={80}
      />
      {/* What an approved shop sells decides its commission and licence, so that goes through support. */}
      {f.change ? (
        <Tip>{t('reg.categoryFixed', { category: categoryName(category ?? '') })}</Tip>
      ) : (
        <>
          <Pick
            label={t('apply.sell')}
            options={categories.map((key) => ({ key, label: categoryName(key) }))}
            on={category ? [category] : []}
            onPick={(key) => f.put({ category: key, subcategories: [] })}
            error={f.error('category')}
          />
          {kinds.length > 0 && (
            <Pick
              label={t('apply.kinds')}
              options={kinds.map(({ key }) => ({ key, label: categoryName(key) }))}
              on={f.form.subcategories ?? []}
              onPick={(key) => f.put({ subcategories: toggle(f.form.subcategories ?? [], key) })}
            />
          )}
          {categoryList.some((c) => c.key === category && c.restricted) && (
            <Tip icon={IdCard}>{t('apply.licence')}</Tip>
          )}
        </>
      )}
      <Field
        label={t('apply.phone')}
        note={t('apply.phoneNote')}
        value={f.form.phone ?? ''}
        onChangeText={(phone) => f.put({ phone })}
        error={f.error('phone')}
        keyboardType="phone-pad"
        maxLength={17}
      />
    </>
  );
}

function Place({ f }: Of) {
  return (
    <>
      <EstatePick
        accent="dark"
        label={t('address.estate')}
        value={f.form.estate}
        onPick={(estate) => {
          const zone = zoneAt(estate);
          f.put({ estate, ...(zone && { town: zone.city, county: zone.region }) });
        }}
        error={f.error('estate')}
      />
      <Row style={{ alignItems: 'flex-start' }}>
        {(['town', 'county'] as const).map((key) => (
          <View key={key} style={{ flex: 1 }}>
            <Field
              label={t(`reg.${key}`)}
              value={f.form[key] ?? ''}
              onChangeText={(v) => f.put({ [key]: v })}
              error={f.error(key)}
              maxLength={60}
            />
          </View>
        ))}
      </Row>
      <Field
        label={t('address.landmark')}
        placeholder={t('apply.landmarkHint')}
        value={f.form.landmark ?? ''}
        onChangeText={(landmark) => f.put({ landmark })}
        error={f.error('landmark')}
        maxLength={160}
      />
      <PinPick
        value={f.form.pin}
        estate={f.form.estate}
        onPick={(pin) => f.put({ pin })}
        error={f.error('pin')}
      />
    </>
  );
}

function Hours({ f }: Of) {
  return (
    <>
      <Row style={{ alignItems: 'flex-start' }}>
        {(['opensAt', 'closesAt'] as const).map((key) => (
          <View key={key} style={{ flex: 1 }}>
            <Field
              label={t(`apply.${key}`)}
              value={f.form[key] ?? ''}
              onChangeText={(v) => f.put({ [key]: v })}
              placeholder="07:00"
              maxLength={5}
              error={f.error(key)}
            />
          </View>
        ))}
      </Row>
      <Text v="tiny">{t('reg.hoursNote')}</Text>
      <Pick
        label={t('apply.modes')}
        options={DELIVERY_MODES.map((key) => ({ key, label: t(`reg.mode.${key}`) }))}
        on={f.form.deliveryModes ?? []}
        onPick={(key) => f.put({ deliveryModes: toggle(f.form.deliveryModes ?? [], key) })}
        error={f.error('deliveryModes')}
      />
    </>
  );
}

function Payment({ f }: Of) {
  const kind = f.form.tillKind ?? 'till';
  return (
    <>
      <Pick
        label={t('apply.paidTo')}
        options={(['till', 'paybill'] as const).map((key) => ({ key, label: t(`till.${key}`) }))}
        on={[kind]}
        onPick={(tillKind) => f.put({ tillKind })}
      />
      <Field
        label={t(`till.${kind}Number`)}
        note={t('apply.tillNote')}
        value={f.form.till ?? ''}
        onChangeText={(till) => f.put({ till: till.replace(/\s/g, '') })}
        keyboardType="number-pad"
        maxLength={9}
        error={f.error('till')}
      />
      <Field
        label={t('apply.kra')}
        placeholder="A123456789B"
        value={f.form.kraPin ?? ''}
        onChangeText={(kraPin) => f.put({ kraPin })}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={11}
        error={f.error('kraPin')}
      />
    </>
  );
}

function Papers({ f }: Of) {
  return (
    <>
      <Pick
        label={t('reg.permit')}
        options={(['yes', 'no'] as const).map((key) => ({
          key,
          label: t(key === 'yes' ? 'reg.permitYes' : 'reg.permitNo'),
        }))}
        on={f.form.permit ? [f.form.permit] : []}
        onPick={(permit) => f.put({ permit })}
        error={f.error('permit')}
      />
      {f.form.permit === 'no' && (
        <Field
          label={t('reg.noPermitWhy')}
          note={t('reg.noPermitNote')}
          value={f.form.noPermitWhy ?? ''}
          onChangeText={(noPermitWhy) => f.put({ noPermitWhy })}
          error={f.error('noPermitWhy')}
          multiline
          maxLength={300}
        />
      )}
      {neededDocuments('business', f.form).map((type) => (
        <DocumentCard
          key={type}
          type={type}
          sent={f.sent[type]}
          onFile={f.onFile(type)}
          error={f.error(type)}
          onSent={(file) => f.setSent(type, file)}
        />
      ))}
    </>
  );
}

const PAGES: (Page & { once?: boolean })[] = [
  {
    title: t('reg.page.owner'),
    needs: () => ['ownerName', 'idNumber', 'mpesaPhone', 'email', 'altName', 'altPhone'],
    body: (f) => <Owner f={f} />,
  },
  {
    title: t('apply.page0'),
    needs: () => ['name', 'category', 'subcategories', 'phone'],
    body: (f) => <Shop f={f} />,
  },
  {
    title: t('reg.page.place'),
    needs: () => ['estate', 'town', 'county', 'landmark', 'pin'],
    body: (f) => <Place f={f} />,
  },
  {
    // Changed later on the shop's own pages, without a check.
    once: true,
    title: t('reg.page.hours'),
    needs: () => ['opensAt', 'closesAt', 'deliveryModes'],
    body: (f) => <Hours f={f} />,
  },
  {
    title: t('apply.page2'),
    needs: () => ['tillKind', 'till', 'kraPin'],
    body: (f) => <Payment f={f} />,
  },
  {
    title: t('apply.page3'),
    intro: t('apply.docsIntro'),
    needs: (f) => [
      'permit',
      ...(f.form.permit === 'no' ? (['noPermitWhy'] as const) : []),
      ...neededDocuments('business', f.form),
    ],
    body: (f) => <Papers f={f} />,
  },
];

/** Registering a business, and later changing what KIOSK checked about it. */
export default function ApplyBusiness() {
  const me = useSession((s) => s.me);
  const change = useLocalSearchParams<{ kind?: string }>().kind === 'change';
  const phone = me ? formatPhone(me.phone) : '';
  return (
    <RegistrationForms
      kind={change ? 'change' : 'registration'}
      title={t(change ? 'reg.changeDetails' : 'apply.business')}
      accent={{ bar: colors.yellow, button: 'yellow' }}
      pages={change ? PAGES.filter((p) => !p.once) : PAGES}
      defaults={{
        ownerName: me?.name ?? '',
        mpesaPhone: phone,
        phone,
        email: me?.email ?? '',
        opensAt: '07:00',
        closesAt: '21:00',
        deliveryModes: ['kiosk_rider'],
        subcategories: [],
        tillKind: 'till',
      }}
    />
  );
}

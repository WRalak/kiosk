import { DELIVERY_MODES, type Category, type Estate } from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import { businessApplication, meResponse } from '@kiosk/validation';
import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { IdCard, Navigation } from '@kiosk/ui/icons';
import { useState } from 'react';
import { View } from 'react-native';
import { DocumentCard, documentList, missing, type Sent } from '@kiosk/ui/documents';
import { categoryName } from '@kiosk/ui/category';
import { Pick, toggle } from '@kiosk/ui/form';
import { EstatePick } from '@kiosk/ui/place';
import { useMarket } from '@kiosk/api-client/market';
import { problems } from '@kiosk/api-client/check';
import { message } from '@kiosk/ui/states';
import { useUnsaved } from '@/components/unsaved';
import { Button, colors, ErrorText, Field, Row, Screen, Steps, Text, Tip } from '@kiosk/ui';
import { t } from '@/i18n';
import { api } from '@kiosk/api-client';
import { whereAmI } from '@kiosk/utilities/location';
import { useSession } from '@kiosk/authentication';

type Mode = (typeof DELIVERY_MODES)[number];
const PAGES = [
  ['name', 'category', 'phone'],
  ['estate', 'landmark', 'opensAt', 'closesAt', 'deliveryModes'],
  ['till', 'kraPin'],
  ['documents'],
] as const;

export default function ApplyBusiness() {
  const router = useRouter();
  const { signedIn, me, setMe } = useSession();
  const { categories, categoryList } = useMarket();
  const [page, setPage] = useState(0);
  const [tried, setTried] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: null as Category | null,
    subcategories: [] as Category[],
    phone: me ? formatPhone(me.phone) : '',
    estate: null as Estate | null,
    landmark: '',
    location: undefined as { lng: number; lat: number } | undefined,
    opensAt: '07:00',
    closesAt: '21:00',
    deliveryModes: ['kiosk_rider'] as Mode[],
    till: '',
    tillKind: 'till' as 'till' | 'paybill',
    kraPin: '',
  });
  const [sent, setSent] = useState<Sent>({});
  const put = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const [start] = useState(form);
  const { dialog, leave } = useUnsaved(JSON.stringify(form) !== JSON.stringify(start));
  const body = {
    ...form,
    role: 'business' as const,
    till: form.till.replace(/\s/g, ''),
    documents: documentList(sent),
  };
  const bad = problems(businessApplication, body);
  const here = PAGES[page]!;
  const kinds = categoryList.filter((c) => c.parent && c.parent === form.category);
  const stuck = here.some((f) => bad[f]) || (page === 3 && missing('business', sent));
  const error = (field: string) =>
    tried ? bad[field] && t(`apply.bad.${field}` as 'apply.bad.name') : undefined;

  const pin = useMutation({
    mutationFn: async () => {
      const found = await whereAmI();
      if ('problem' in found)
        throw new Error(t(found.problem === 'denied' ? 'address.pinDenied' : 'address.pinFar'));
      put({ location: found.at });
    },
  });
  const send = useMutation({
    mutationFn: () => api('POST', '/v1/me/applications', meResponse, body),
    onSuccess: (next) => {
      setMe(next);
      leave(() => router.replace('/status'));
    },
  });
  if (!signedIn) return <Redirect href="/" />;
  const next = () => {
    if (stuck) return setTried(true);
    setTried(false);
    if (page < 3) setPage(page + 1);
    else send.mutate();
  };
  return (
    <Screen
      title={t('apply.business')}
      onBack={() =>
        page ? setPage(page - 1) : router.canGoBack() ? router.back() : router.replace('/status')
      }
      footer={
        <>
          {send.error && <ErrorText>{message(send.error)}</ErrorText>}
          <Button
            kind={page === 3 ? 'yellow' : 'dark'}
            label={t(page === 3 ? 'apply.submit' : 'common.continue')}
            busy={send.isPending}
            onPress={next}
          />
        </>
      }
    >
      {dialog}
      <Steps of={4} at={page + 1} color={colors.yellow} />
      <Text v="h1">{t(`apply.page${page}` as 'apply.page0')}</Text>
      {page === 0 && (
        <>
          <Field
            label={t('apply.name')}
            value={form.name}
            onChangeText={(name) => put({ name })}
            error={error('name')}
            maxLength={80}
          />
          <Pick
            label={t('apply.sell')}
            options={categories.map((key) => ({
              key,
              label: categoryName(key),
            }))}
            on={form.category ? [form.category] : []}
            onPick={(category) => put({ category, subcategories: [] })}
            error={error('category')}
          />
          {kinds.length > 0 && (
            <Pick
              label={t('apply.kinds')}
              options={kinds.map(({ key }) => ({ key, label: categoryName(key) }))}
              on={form.subcategories}
              onPick={(key) => put({ subcategories: toggle(form.subcategories, key) })}
            />
          )}
          {categoryList.some((c) => c.key === form.category && c.restricted) && (
            <Tip icon={IdCard}>{t('apply.licence')}</Tip>
          )}
          <Field
            label={t('apply.phone')}
            note={t('apply.phoneNote')}
            value={form.phone}
            onChangeText={(phone) => put({ phone })}
            keyboardType="phone-pad"
            maxLength={17}
            error={error('phone')}
          />
        </>
      )}
      {page === 1 && (
        <>
          <EstatePick
            accent="dark"
            label={t('address.estate')}
            value={form.estate ?? undefined}
            onPick={(estate) => put({ estate })}
            error={error('estate')}
          />
          <Field
            label={t('address.landmark')}
            placeholder={t('apply.landmarkHint')}
            value={form.landmark}
            onChangeText={(landmark) => put({ landmark })}
            error={error('landmark')}
            maxLength={160}
          />
          <Button
            small
            kind="outline"
            icon={Navigation}
            label={t(form.location ? 'apply.pinned' : 'apply.pin')}
            busy={pin.isPending}
            onPress={() => pin.mutate()}
          />
          <Text v="tiny">{pin.error ? message(pin.error) : t('apply.pinNote')}</Text>
          <Row style={{ alignItems: 'flex-start' }}>
            {(['opensAt', 'closesAt'] as const).map((key) => (
              <View key={key} style={{ flex: 1 }}>
                <Field
                  label={t(`apply.${key}`)}
                  value={form[key]}
                  onChangeText={(v) => put({ [key]: v })}
                  placeholder="07:00"
                  maxLength={5}
                  error={error(key)}
                />
              </View>
            ))}
          </Row>
          <Pick
            label={t('apply.modes')}
            options={DELIVERY_MODES.map((key) => ({ key, label: t(`mode.${key}`) }))}
            on={form.deliveryModes}
            onPick={(key) => put({ deliveryModes: toggle(form.deliveryModes, key) })}
            error={error('deliveryModes')}
          />
        </>
      )}
      {page === 2 && (
        <>
          <Pick
            label={t('apply.paidTo')}
            options={(['till', 'paybill'] as const).map((key) => ({ key, label: t(`till.${key}`) }))}
            on={[form.tillKind]}
            onPick={(tillKind) => put({ tillKind })}
          />
          <Field
            label={t(`till.${form.tillKind}Number`)}
            note={t('apply.tillNote')}
            value={form.till}
            onChangeText={(till) => put({ till })}
            keyboardType="number-pad"
            maxLength={9}
            error={error('till')}
          />
          <Field
            label={t('apply.kra')}
            placeholder="A123456789B"
            value={form.kraPin}
            onChangeText={(kraPin) => put({ kraPin })}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={11}
            error={error('kraPin')}
          />
        </>
      )}
      {page === 3 && (
        <>
          <Text>{t('apply.docsIntro')}</Text>
          {(['national_id', 'business_permit', 'shop_front'] as const).map((type) => (
            <DocumentCard
              key={type}
              type={type}
              sent={sent}
              onSent={(key) => setSent((s) => ({ ...s, [type]: key }))}
            />
          ))}
          {tried && missing('business', sent) && <ErrorText>{t('apply.docsMissing')}</ErrorText>}
        </>
      )}
    </Screen>
  );
}

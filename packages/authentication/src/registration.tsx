import {
  EDITABLE_APPLICATION,
  type Applicant,
  type ApplicationKind,
  type ApplicationStatus,
  type DocumentType,
} from '@kiosk/shared-types';
import { api, ApiError } from '@kiosk/api-client';
import { fieldError, problems } from '@kiosk/api-client/check';
import { APP } from '@kiosk/api-client/config';
import { queryClient, useLoad } from '@kiosk/api-client/query';
import { Button, Card, colors, Confirm, ErrorText, Screen, Steps, Text, Tip, type Tone } from '@kiosk/ui';
import { categoryName } from '@kiosk/ui/category';
import type { SentDocument } from '@kiosk/ui/documents';
import { t, type SharedKey } from '@kiosk/ui/i18n';
import { Bones, Loaded, message } from '@kiosk/ui/states';
import {
  businessRegistration,
  meResponse,
  nationalId,
  registrationResponse,
  riderRegistration,
  type Registration,
  type RegistrationForm,
  type Registrations,
} from '@kiosk/validation';
import { formatPhone } from '@kiosk/utilities';
import { useMutation } from '@tanstack/react-query';
import { Redirect, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSession } from '.';
import { NOTICES } from './notices';

const ROLE = APP as Applicant;
const KEY = ['registration', ROLE];
const schema = ROLE === 'business' ? businessRegistration : riderRegistration;
const keep = (data: Registrations) => void queryClient.setQueryData(KEY, data);

/** This person's own registration, and new details of theirs that wait for a check. */
export const useRegistration = (every?: number) =>
  useLoad(KEY, () => api('GET', `/v1/me/registration/${ROLE}`, registrationResponse), {
    staleTime: 0,
    ...(every && { refetchInterval: every }),
  });
export const refreshRegistration = () => queryClient.invalidateQueries({ queryKey: KEY });
export const dropChange = () =>
  api('DELETE', `/v1/me/registration/${ROLE}/change`, registrationResponse).then(keep);

export const canSend = (status: ApplicationStatus) =>
  (EDITABLE_APPLICATION as readonly string[]).includes(status);
export const STATUS_TONE: Record<ApplicationStatus, Tone> = {
  draft: 'sand',
  submitted: 'yellow',
  pending_review: 'yellow',
  under_verification: 'navy',
  info_required: 'orange',
  approved: 'green',
  rejected: 'red',
  suspended: 'red',
  deactivated: 'sand',
};

export type Field = Exclude<keyof RegistrationForm, 'pin'>;
/** What a page of the form can use. */
export interface Filling {
  form: RegistrationForm;
  put: (patch: RegistrationForm) => void;
  idNumber: string;
  setId: (n: string) => void;
  /** The end of the number KIOSK already has. */
  idEnds: string | null;
  sent: Partial<Record<DocumentType, SentDocument>>;
  setSent: (type: DocumentType, file: SentDocument) => void;
  /** What is wrong with a field, once they tried to go on, or that KIOSK asked about it. */
  error: (key: keyof RegistrationForm | DocumentType | 'idNumber') => string | undefined;
  /** KIOSK already has this one from when they registered. */
  onFile: (type: DocumentType) => boolean;
  /** New details of an approved account, and not a first registration. */
  change: boolean;
}
export interface Page {
  title: string;
  intro?: string;
  /** What has to be right before the next page opens. */
  needs: (f: Filling) => readonly (keyof RegistrationForm | DocumentType | 'idNumber')[];
  body: (f: Filling) => ReactNode;
}

const given = (v: unknown) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);
const isPhone = (key: string) => key.toLowerCase().endsWith('phone');
/** Numbers as people write them, and not as the server keeps them. */
const readable = (form: RegistrationForm): RegistrationForm =>
  Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, isPhone(k) && typeof v === 'string' && v ? formatPhone(v) : v]),
  );
/** A value as it is read back to the person who typed it. */
export function told(key: keyof RegistrationForm, form: RegistrationForm): string {
  const v = form[key];
  if (!given(v)) return t('reg.notGiven');
  if (key === 'pin') return t('reg.pinMarked');
  if (key === 'category' || key === 'subcategories')
    return [v]
      .flat()
      .map((c) => categoryName(String(c)))
      .join(', ');
  if (key === 'deliveryModes') return form.deliveryModes!.map((m) => t(`reg.mode.${m}`)).join(', ');
  if (key === 'vehicle') return t(`vehicle.${form.vehicle!}`);
  if (key === 'permit') return t(form.permit === 'yes' ? 'reg.permitYes' : 'reg.permitNo');
  if (key === 'tillKind') return t(form.tillKind === 'till' ? 'reg.isTill' : 'reg.isPaybill');
  if (isPhone(key)) return formatPhone(String(v));
  return Array.isArray(v) ? v.join(', ') : String(v);
}
export const Told = ({ label, value }: { label: string; value: string }) => (
  <View style={{ gap: 2 }}>
    <Text v="tiny">{label}</Text>
    <Text color={colors.charcoal}>{value}</Text>
  </View>
);
export const Answers = ({ form, only }: { form: RegistrationForm; only?: readonly string[] }) => {
  const asked = (Object.keys(schema.shape) as (keyof RegistrationForm)[]).filter(
    (k) => !only || only.includes(k),
  );
  return (
    <Card gap={12}>
      {asked
        .filter((k) => given(form[k]))
        .map((k) => (
          <Told key={k} label={t(`reg.${k}` as SharedKey)} value={told(k, form)} />
        ))}
    </Card>
  );
};

type Props = {
  title: string;
  pages: Page[];
  defaults: RegistrationForm;
  accent: { bar: string; button: 'yellow' | 'green' };
};
/**
 * Registering, page by page. Each page is saved on the server as it is finished, so it can be continued on any phone.
 * The same pages change the details of an account that is already approved.
 */
export function RegistrationForms({ kind, ...props }: Props & { kind: ApplicationKind }) {
  const { signedIn } = useSession();
  const query = useRegistration();
  if (!signedIn) return <Redirect href="/" />;
  return (
    <Loaded
      query={query}
      bones={
        <Screen title={props.title}>
          <Bones of="row" count={6} />
        </Screen>
      }
    >
      {(data) => {
        const { registration, change } = data;
        const now = kind === 'change' ? change : registration;
        if (kind === 'change' && registration?.status !== 'approved') return <Redirect href="/status" />;
        if (now && !canSend(now.status))
          return <Redirect href={kind === 'change' ? '/details' : '/status'} />;
        return <OnePage kind={kind} {...props} from={now} base={registration} />;
      }}
    </Loaded>
  );
}

/** The documents of a page: the ones it needs, and any other that was sent. */
const papersOf = (needs: readonly string[], sent: Filling['sent']) => {
  const needed = needs.filter((k) => !(k in schema.shape) && k !== 'idNumber');
  return needed.length ? [...new Set([...needed, ...Object.keys(sent)])] : [];
};

function OnePage({
  kind,
  title,
  pages,
  defaults,
  accent,
  from: latest,
  base: latestBase,
}: Props & { kind: ApplicationKind; from: Registration | null; base: Registration | null }) {
  const router = useRouter();
  const setMe = useSession((s) => s.setMe);
  // As it was when the page opened. Saving gives back the same, and must not type over what comes next.
  const [{ from, base }] = useState({ from: latest, base: latestBase });
  const change = kind === 'change';
  const [form, setForm] = useState<RegistrationForm>(() =>
    readable(from?.form ?? (change ? (base?.form ?? {}) : defaults)),
  );
  const [idNumber, setIdNumber] = useState('');
  const [sent, setSentAll] = useState<Filling['sent']>(() =>
    Object.fromEntries((from?.documents ?? []).map((d) => [d, true])),
  );
  const asked = from?.asked ?? [];
  const [answered, setAnswered] = useState<string[]>([]);
  const touch = (...keys: string[]) => setAnswered((old) => [...new Set([...old, ...keys])]);
  const [dirty, setDirty] = useState(false);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<unknown>(null);
  const idEnds = from?.idEnds ?? (change ? (base?.idEnds ?? null) : null);

  const bad = problems(schema, form);
  const wrong = (key: string): boolean => {
    if (key === 'idNumber') return idNumber ? !nationalId.safeParse(idNumber).success : !idEnds;
    if (key in schema.shape) return Boolean(bad[key]);
    return !sent[key as DocumentType] && !(change && base?.documents.includes(key as DocumentType));
  };
  const f: Filling = {
    form,
    put: (patch) => {
      setForm((old) => ({ ...old, ...patch }));
      setDirty(true);
      touch(...Object.keys(patch));
    },
    idNumber,
    setId: (n) => {
      setIdNumber(n);
      setDirty(true);
      touch('idNumber');
    },
    idEnds,
    sent,
    setSent: (type, file) => {
      setSentAll((old) => ({ ...old, [type]: file }));
      setDirty(true);
      touch(type);
    },
    error: (key) =>
      tried && wrong(key)
        ? t(key in schema.shape || key === 'idNumber' ? (`reg.bad.${key}` as SharedKey) : 'reg.bad.document')
        : answered.includes(key)
          ? undefined
          : asked.includes(key)
            ? t('reg.askedHere')
            : fieldError(refused, key),
    onFile: (type) => change && Boolean(base?.documents.includes(type)),
    change,
  };
  const review: Page = { title: t('reg.review'), needs: () => [], body: () => null };
  const all = [...pages, review];
  const [page, setPage] = useState(() => {
    // Straight to the first thing KIOSK asked about, or on from where they were.
    const at = pages.findIndex((p) => p.needs(f).some((k) => asked.includes(k)));
    return at >= 0 ? at : from?.status === 'draft' ? Math.min(from.step, pages.length) : 0;
  });
  const last = page === pages.length;
  const here = all[page]!;

  const save = useMutation({
    mutationFn: (step: number) =>
      api('PUT', `/v1/me/registration/${ROLE}/${kind}`, registrationResponse, {
        step,
        form,
        ...(idNumber && !wrong('idNumber') && { idNumber }),
        documents: Object.entries(sent).flatMap(([type, file]) =>
          file && file !== true ? [{ type, key: file.key }] : [],
        ),
      }),
    onSuccess: () => setDirty(false),
  });
  const send = useMutation({
    mutationFn: async () => {
      await save.mutateAsync(pages.length);
      const data = await api('POST', `/v1/me/registration/${ROLE}/${kind}/submit`, registrationResponse);
      return { data, me: await api('GET', '/v1/me', meResponse).catch(() => null) };
    },
    onSuccess: ({ data, me }) => {
      if (me) setMe(me);
      void queryClient.invalidateQueries({ queryKey: NOTICES });
      leave(() => {
        keep(data);
        router.replace(change ? '/details' : '/status');
      });
    },
    onError: (err) => {
      setRefused(err);
      // The server is the judge. If it finds something, the page it is on opens.
      if (!(err instanceof ApiError)) return;
      const at = pages.findIndex((p) => p.needs(f).some((k) => fieldError(err, k)));
      if (at >= 0) setPage(at);
    },
  });

  // Leaving saves first, whichever way they leave. Only when that fails is there something to ask.
  const [free, setFree] = useState(false);
  const [stuck, setStuck] = useState<(() => void) | null>(null);
  const go = useRef<(() => void) | null>(null);
  const leave = (next: () => void) => {
    go.current = next;
    setFree(true);
  };
  useEffect(() => {
    if (!free) return;
    go.current?.();
    go.current = null;
  }, [free]);
  usePreventRemove(dirty && !free, ({ repeat }) =>
    save.mutate(page, {
      onSuccess: () => {
        void refreshRegistration();
        leave(repeat);
      },
      onError: () => setStuck(() => repeat),
    }),
  );
  const out = () => (router.canGoBack() ? router.back() : router.replace(change ? '/details' : '/status'));
  const next = () => {
    if (last) return send.mutate();
    if (here.needs(f).some(wrong)) return setTried(true);
    setTried(false);
    setRefused(null);
    save.mutate(page + 1, { onSuccess: () => setPage(page + 1) });
  };
  const failed = send.error ?? save.error;
  const busy = save.isPending || send.isPending;
  return (
    <Screen
      // Each page starts at its top.
      key={page}
      title={title}
      onBack={() => (page ? setPage(page - 1) : out())}
      footer={
        <>
          {failed && <ErrorText>{message(failed)}</ErrorText>}
          {tried && here.needs(f).some(wrong) && <ErrorText>{t('reg.fixPage')}</ErrorText>}
          <Button
            kind={last ? accent.button : 'dark'}
            label={t(last ? 'apply.submit' : 'reg.next')}
            busy={busy}
            onPress={next}
          />
          {!last && <Button small kind="quiet" label={t('reg.later')} disabled={busy} onPress={out} />}
        </>
      }
    >
      <Confirm
        open={stuck !== null}
        title={t('reg.notSaved')}
        body={t('reg.notSavedBody')}
        yes={t('reg.leaveAnyway')}
        no={t('reg.stay')}
        onYes={() => {
          const away = stuck;
          setStuck(null);
          if (away) leave(away);
        }}
        onClose={() => setStuck(null)}
      />
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t('reg.step', { n: page + 1, of: all.length })}
        accessibilityValue={{ min: 1, max: all.length, now: page + 1 }}
        style={{ gap: 6 }}
      >
        <Steps of={all.length} at={page + 1} color={accent.bar} />
        <Text v="tiny">{t('reg.step', { n: page + 1, of: all.length })}</Text>
      </View>
      <Text v="h1">{here.title}</Text>
      {from?.note && canSend(from.status) && from.status !== 'draft' && (
        <Tip tint={colors.orangeTint}>{t('reg.told', { note: from.note })}</Tip>
      )}
      {here.intro && <Text>{here.intro}</Text>}
      {here.body(f)}
      {last && (
        <>
          <Text>{t(change ? 'reg.reviewChange' : 'reg.reviewBody')}</Text>
          {pages.map((p, i) => (
            <View key={p.title} style={{ gap: 8 }}>
              <Card gap={12}>
                <Text v="strong">{p.title}</Text>
                {p
                  .needs(f)
                  .filter((k) => k in schema.shape)
                  .map((k) => (
                    <Told
                      key={k}
                      label={t(`reg.${k}` as SharedKey)}
                      value={told(k as keyof RegistrationForm, form)}
                    />
                  ))}
                {p.needs(f).includes('idNumber') && (
                  <Told
                    label={t('reg.idNumber')}
                    value={idNumber || t('reg.idEnds', { ends: idEnds ?? '' })}
                  />
                )}
                {papersOf(p.needs(f), sent).map((k) => (
                  <Told
                    key={k}
                    label={t(`doc.${k as DocumentType}`)}
                    value={t(sent[k as DocumentType] ? 'reg.docReady' : 'reg.docOnFile')}
                  />
                ))}
                <Button small kind="quiet" label={t('reg.edit')} onPress={() => setPage(i)} />
              </Card>
            </View>
          ))}
          <Tip>{t(change ? 'reg.changeRules' : 'reg.free')}</Tip>
        </>
      )}
    </Screen>
  );
}

import {
  businessResponse,
  clash,
  PAUSE_KINDS,
  setHoursBody,
  type Period,
  type SpecialDay,
} from '@kiosk/validation';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Plus, Trash2 } from '@kiosk/ui/icons';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { useUnsaved } from '@/components/unsaved';
import { t } from '@/i18n';
import { useCan, useShop } from '@/lib/work';
import { api } from '@kiosk/api-client';
import { useAct } from '@kiosk/api-client/query';
import {
  Button,
  Card,
  Chip,
  Chips,
  colors,
  Divider,
  ErrorText,
  Field,
  font,
  IconButton,
  Press,
  Row,
  Screen,
  Sheet,
  Text,
  Flip,
} from '@kiosk/ui';
import { dayText, momentText, OpenBadge, openingText, periodsText } from '@kiosk/ui/hours';
import { Bones, Loaded, message } from '@kiosk/ui/states';

type Shop = z.output<typeof businessResponse>;
const DAYS = [1, 2, 3, 4, 5, 6, 0];

export default function Hours() {
  const shop = useShop();
  return (
    <Loaded
      query={shop}
      bones={
        <Screen title={t('shop.hours')}>
          <Bones of="row" count={6} />
        </Screen>
      }
    >
      {(s) => <Editor shop={s} />}
    </Loaded>
  );
}

/** Sends one change and keeps what the server answered. */
function useChange<V>(run: (input: V) => Promise<Shop>, done?: () => void) {
  const client = useQueryClient();
  return useAct(run, ['shop', 'home', 'branches'], (next) => {
    client.setQueryData(['shop'], next);
    done?.();
  });
}

function Editor({ shop }: { shop: Shop }) {
  const { hours } = shop;
  const may = useCan('profile') && hours.status !== 'suspended';
  const saved = JSON.stringify([hours.week, hours.specialDays]);
  // What is being changed here. Nothing means the page follows the server.
  const [draft, setDraft] = useState<{ week: typeof hours.week; specialDays: SpecialDay[] } | null>(null);
  const { week, specialDays } = draft ?? hours;
  const dirty = draft !== null && JSON.stringify([draft.week, draft.specialDays]) !== saved;
  const { dialog } = useUnsaved(dirty);
  const [day, setDay] = useState<number | null>(null);
  const [special, setSpecial] = useState<SpecialDay | null>(null);
  const put = (patch: Partial<NonNullable<typeof draft>>) => setDraft({ week, specialDays, ...patch });
  const of = (d: number) => week.find((w) => w.day === d)?.periods ?? [];

  const save = useChange(
    () => api('PUT', '/v1/business/hours', businessResponse, { week, specialDays }),
    () => setDraft(null),
  );
  const later = useChange((takesScheduled: boolean) =>
    api('PUT', '/v1/business/hours', businessResponse, { takesScheduled }),
  );
  const wrong = setHoursBody.safeParse({ week, specialDays }).error?.issues[0]?.path[0];

  return (
    <Screen
      title={t('shop.hours')}
      footer={
        dirty && (
          <>
            {save.error && <ErrorText>{message(save.error)}</ErrorText>}
            {wrong && <ErrorText>{t('hoursPage.oneDay')}</ErrorText>}
            <Row style={{ alignItems: 'stretch' }}>
              <Button
                kind="outline"
                style={{ flex: 1 }}
                label={t('hoursPage.undo')}
                onPress={() => setDraft(null)}
              />
              <Button
                style={{ flex: 1 }}
                label={t('common.save')}
                busy={save.isPending}
                disabled={Boolean(wrong)}
                onPress={() => save.mutate()}
              />
            </Row>
          </>
        )
      }
    >
      {dialog}
      <Now shop={shop} may={may} />
      <Card>
        <Text v="h3">{t('hoursPage.week')}</Text>
        <Text v="small">{t(may ? 'hoursPage.weekNote' : 'hoursPage.readOnly')}</Text>
        {DAYS.map((d, i) => (
          <View key={d}>
            {i > 0 && <Divider />}
            <DayRow
              label={dayText(d)}
              value={periodsText(of(d))}
              onPress={may ? () => setDay(d) : undefined}
            />
          </View>
        ))}
        <Text v="tiny">{t('hoursPage.zone', { zone: hours.timezone.replaceAll('_', ' ') })}</Text>
      </Card>
      <Card>
        <Text v="h3">{t('hours.special')}</Text>
        <Text v="small">{t('hoursPage.specialNote')}</Text>
        {specialDays.map((d) => (
          <DayRow
            key={d.date}
            label={[d.date, d.name].filter(Boolean).join(' · ')}
            value={periodsText(d.periods)}
            onPress={may ? () => setSpecial(d) : undefined}
          />
        ))}
        {may && (
          <Button
            small
            kind="outline"
            icon={Plus}
            label={t('hoursPage.addSpecial')}
            onPress={() => setSpecial({ date: '', name: '', periods: [] })}
          />
        )}
      </Card>
      <Card>
        {may && hours.schedulingAllowed ? (
          <Flip
            on={later.isPending ? later.variables : hours.takesScheduled}
            label={t('hoursPage.later')}
            onChange={(on) => later.mutate(on)}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text v="h3">{t('hoursPage.later')}</Text>
              <Text v="small">{t('hoursPage.laterNote')}</Text>
            </View>
          </Flip>
        ) : (
          <>
            <Text v="h3">{t('hoursPage.later')}</Text>
            <Text v="small">{t(hours.schedulingAllowed ? 'hoursPage.laterNote' : 'hoursPage.laterOff')}</Text>
          </>
        )}
        {later.error && <ErrorText>{message(later.error)}</ErrorText>}
      </Card>
      {day !== null && (
        <PeriodsSheet
          title={dayText(day)}
          start={of(day)}
          onClose={() => setDay(null)}
          onDone={(periods, all) => {
            put({ week: DAYS.map((d) => ({ day: d, periods: all || d === day ? periods : of(d) })) });
            setDay(null);
          }}
        />
      )}
      {special && (
        <SpecialSheet
          start={special}
          today={hours.today}
          taken={specialDays.map((d) => d.date).filter((d) => d !== special.date)}
          onClose={() => setSpecial(null)}
          onDone={(next) => {
            const rest = specialDays.filter((d) => d.date !== special.date);
            put({
              specialDays: next ? [...rest, next].sort((a, b) => a.date.localeCompare(b.date)) : rest,
            });
            setSpecial(null);
          }}
        />
      )}
    </Screen>
  );
}

const DayRow = ({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) => (
  <Press
    accessibilityRole={onPress ? 'button' : undefined}
    accessibilityLabel={`${label}, ${value}`}
    disabled={!onPress}
    onPress={onPress}
    style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}
  >
    <Text color={colors.charcoal} style={{ flex: 1, fontFamily: font.semibold }}>
      {label}
    </Text>
    <Text style={{ flex: 1.2, textAlign: 'right' }}>{value}</Text>
    {onPress && <ChevronRight size={18} color={colors.muted} />}
  </Press>
);

// ---- Now ----

function Now({ shop, may }: { shop: Shop; may: boolean }) {
  const { hours } = shop;
  const [sheet, setSheet] = useState<'pause' | 'open' | null>(null);
  const reopen = useChange(
    (minutes: number | null) =>
      api('POST', '/v1/business/reopen', businessResponse, minutes === null ? {} : { minutes }),
    () => setSheet(null),
  );
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text v="h3">{t('hoursPage.now')}</Text>
        <OpenBadge status={hours.status} />
      </Row>
      <Text v="strong">{hours.status === 'suspended' ? t('shop.suspendedBody') : openingText(hours)}</Text>
      {hours.pause && (
        <Text>
          {[t(`hoursPage.is.${hours.pause.kind}`), hours.pause.note && `“${hours.pause.note}”`]
            .filter(Boolean)
            .join(' ')}
        </Text>
      )}
      {hours.extraUntil && <Text>{t('hoursPage.extra', { when: momentText(hours.extraUntil) })}</Text>}
      <Text v="small">{t('hoursPage.carryOn')}</Text>
      {reopen.error && !sheet && <ErrorText>{message(reopen.error)}</ErrorText>}
      {may &&
        (hours.pause ? (
          <Button
            kind="green"
            label={t('hoursPage.reopen')}
            busy={reopen.isPending}
            onPress={() => reopen.mutate(null)}
          />
        ) : hours.accepting ? (
          <Button kind="outline" label={t('hoursPage.stop')} onPress={() => setSheet('pause')} />
        ) : (
          <>
            <Button kind="green" label={t('hoursPage.openNow')} onPress={() => setSheet('open')} />
            <Button kind="outline" label={t('hoursPage.stop')} onPress={() => setSheet('pause')} />
          </>
        ))}
      <PauseSheet open={sheet === 'pause'} onClose={() => setSheet(null)} />
      <Sheet open={sheet === 'open'} onClose={() => setSheet(null)} title={t('hoursPage.openNow')}>
        <Text>{t('hoursPage.openNowNote')}</Text>
        {[60, 120, 240, 480]
          .filter((m) => m <= hours.maxExtraMinutes)
          .map((m) => (
            <Button
              key={m}
              kind="outline"
              label={span(m)}
              busy={reopen.isPending && reopen.variables === m}
              disabled={reopen.isPending}
              onPress={() => reopen.mutate(m)}
            />
          ))}
        {reopen.error && <ErrorText>{message(reopen.error)}</ErrorText>}
      </Sheet>
    </Card>
  );
}
const span = (minutes: number) =>
  minutes < 60
    ? t('hoursPage.minutes', { n: minutes })
    : minutes === 60
      ? t('hoursPage.hour')
      : t('hoursPage.hours', { n: minutes / 60 });

const LENGTHS = [15, 30, 60, 120, 'next', 'open'] as const;
/** Pausing, closing for longer and emergencies: the same question, with the usual answer already chosen. */
function PauseSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof PAUSE_KINDS)[number]>('paused');
  const [length, setLength] = useState<(typeof LENGTHS)[number]>(30);
  const [note, setNote] = useState('');
  const pause = useChange(
    () =>
      api('POST', '/v1/business/pause', businessResponse, {
        kind,
        note,
        ...(length === 'next' ? { untilNextOpening: true } : length !== 'open' && { minutes: length }),
      }),
    () => {
      setNote('');
      onClose();
    },
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('hoursPage.stop')}>
      <Chips>
        {PAUSE_KINDS.map((k) => (
          <Chip
            key={k}
            accent="orange"
            label={t(`hoursPage.kind.${k}`)}
            on={k === kind}
            onPress={() => {
              setKind(k);
              setLength(k === 'paused' ? 30 : k === 'closed' ? 'next' : 'open');
            }}
          />
        ))}
      </Chips>
      <Text v="small">{t(`hoursPage.about.${kind}`)}</Text>
      <Text v="label">{t('hoursPage.howLong')}</Text>
      <Chips>
        {LENGTHS.map((l) => (
          <Chip
            key={l}
            label={typeof l === 'number' ? span(l) : t(`hoursPage.${l}`)}
            on={l === length}
            onPress={() => setLength(l)}
          />
        ))}
      </Chips>
      <Field
        label={t('hoursPage.note')}
        note={t('hoursPage.noteNote')}
        value={note}
        onChangeText={setNote}
        maxLength={120}
      />
      {pause.error && <ErrorText>{message(pause.error)}</ErrorText>}
      <Button label={t('hoursPage.stopNow')} busy={pause.isPending} onPress={() => pause.mutate()} />
    </Sheet>
  );
}

// ---- Times ----

/** "8" and "830" are enough: a number keyboard has no colon. */
const asTime = (typed: string): string => {
  const digits = typed.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, -2).padStart(2, '0')}:${digits.slice(-2)}` : digits;
};
const finished = (typed: string): string => {
  const digits = typed.replace(/\D/g, '');
  if (!digits) return '';
  return asTime(digits.length <= 2 ? `${digits.padStart(2, '0')}00` : digits.padStart(4, '0'));
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const problem = (periods: Period[]): string | null =>
  periods.some((p) => !TIME.test(p.from) || !TIME.test(p.to))
    ? t('hoursPage.badTime')
    : clash(periods)
      ? t('hoursPage.clash')
      : null;

function Times({ periods, onChange }: { periods: Period[]; onChange: (next: Period[]) => void }) {
  const set = (i: number, patch: Partial<Period>) =>
    onChange(periods.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  return (
    <>
      {periods.map((p, i) => (
        <Row key={i} style={{ alignItems: 'flex-end' }}>
          {(['from', 'to'] as const).map((k) => (
            <View key={k} style={{ flex: 1 }}>
              <Field
                label={t(k === 'from' ? 'profileShop.opensAt' : 'profileShop.closesAt')}
                value={p[k]}
                onChangeText={(v) => set(i, { [k]: v.replace(/[^\d:]/g, '').slice(0, 5) })}
                onBlur={() => set(i, { [k]: finished(p[k]) })}
                keyboardType="number-pad"
                placeholder={k === 'from' ? '08:00' : '20:00'}
              />
            </View>
          ))}
          <IconButton
            icon={Trash2}
            size={20}
            label={t('hoursPage.removeTime')}
            onPress={() => onChange(periods.filter((_, n) => n !== i))}
          />
        </Row>
      ))}
      {periods.length > 0 && periods.length < 4 && (
        <Button
          small
          kind="quiet"
          icon={Plus}
          label={t('hoursPage.addBreak')}
          onPress={() => onChange([...periods, { from: '', to: '' }])}
        />
      )}
    </>
  );
}
const USUAL: Period[] = [{ from: '08:00', to: '20:00' }];
const tidy = (periods: Period[]) =>
  periods
    .map((p) => ({ from: finished(p.from), to: finished(p.to) }))
    .sort((a, b) => a.from.localeCompare(b.from));

const OpenThatDay = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <Flip on={on} label={t('hoursPage.openDay')} onChange={onChange} style={{ minHeight: 44 }}>
    <Text v="strong" style={{ flex: 1 }}>
      {t(on ? 'hoursPage.openDay' : 'hoursPage.closedDay')}
    </Text>
  </Flip>
);

function PeriodsSheet({
  title,
  start,
  onClose,
  onDone,
}: {
  title: string;
  start: Period[];
  onClose: () => void;
  onDone: (periods: Period[], everyDay: boolean) => void;
}) {
  const [periods, setPeriods] = useState(start);
  const [tried, setTried] = useState(false);
  const next = tidy(periods);
  const bad = problem(next);
  const done = (all: boolean) => (bad ? setTried(true) : onDone(next, all));
  return (
    <Sheet open onClose={onClose} title={title}>
      <OpenThatDay
        on={periods.length > 0}
        onChange={(on) => setPeriods(on ? (start.length ? start : USUAL) : [])}
      />
      <Times periods={periods} onChange={setPeriods} />
      {periods.length > 0 && <Text v="small">{t('hoursPage.late')}</Text>}
      {tried && bad && <ErrorText>{bad}</ErrorText>}
      <Button label={t('hoursPage.done')} onPress={() => done(false)} />
      <Button kind="outline" label={t('hoursPage.everyDay')} onPress={() => done(true)} />
    </Sheet>
  );
}

function SpecialSheet({
  start,
  today,
  taken,
  onClose,
  onDone,
}: {
  start: SpecialDay;
  today: string;
  taken: string[];
  onClose: () => void;
  onDone: (day: SpecialDay | null) => void;
}) {
  const [form, setForm] = useState(start);
  const [tried, setTried] = useState(false);
  const put = (patch: Partial<SpecialDay>) => setForm((f) => ({ ...f, ...patch }));
  const real = !Number.isNaN(Date.parse(`${form.date}T00:00:00Z`)) && /^\d{4}-\d\d-\d\d$/.test(form.date);
  const badDate =
    !real || form.date < today
      ? t('hoursPage.badDate')
      : taken.includes(form.date)
        ? t('hoursPage.taken')
        : undefined;
  const periods = tidy(form.periods);
  const bad = problem(periods);
  const extra: ReactNode = start.date !== '' && (
    <Button kind="quiet" icon={Trash2} label={t('hoursPage.removeDay')} onPress={() => onDone(null)} />
  );
  return (
    <Sheet open onClose={onClose} title={t('hoursPage.special')}>
      <Field
        label={t('hoursPage.date')}
        note={t('hoursPage.dateNote')}
        value={form.date}
        onChangeText={(v) => {
          const d = v.replace(/\D/g, '').slice(0, 8);
          put({ date: [d.slice(0, 4), d.slice(4, 6), d.slice(6)].filter(Boolean).join('-') });
        }}
        keyboardType="number-pad"
        placeholder={today}
        error={tried ? badDate : undefined}
      />
      <Field
        label={t('hoursPage.name')}
        value={form.name}
        onChangeText={(name) => put({ name })}
        maxLength={60}
      />
      <OpenThatDay on={form.periods.length > 0} onChange={(on) => put({ periods: on ? USUAL : [] })} />
      <Times periods={form.periods} onChange={(next) => put({ periods: next })} />
      {tried && bad && <ErrorText>{bad}</ErrorText>}
      <Button
        label={t('hoursPage.done')}
        onPress={() =>
          badDate || bad ? setTried(true) : onDone({ ...form, name: form.name.trim(), periods })
        }
      />
      {extra}
    </Sheet>
  );
}

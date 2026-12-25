import type { Availability, customerHours, Moment, OpenState } from '@kiosk/validation';
import { View } from 'react-native';
import type { z } from 'zod';
import { Badge, Card, colors, font, Row, Text, type Tone } from '.';
import { t, type SharedKey } from './i18n';

const tones: Record<OpenState, Tone> = {
  open: 'green',
  closing_soon: 'orange',
  closed: 'red',
  paused: 'yellow',
  suspended: 'dark',
};
export const stateName = (status: OpenState): string => t(`hours.${status}`);
/** Says it in words as well as in colour. */
export const OpenBadge = ({ status }: { status: OpenState }) => (
  <Badge tone={tones[status]} label={stateName(status)} />
);

export const dayText = (day: number): string => t(`hours.day${day}` as SharedKey);
/** "25/12", which reads the same in every language here. */
const dateText = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
/** "today at 14:00", "on Monday at 08:00". */
export const momentText = (m: Moment): string =>
  m.inDays === 0
    ? t('hours.today', { time: m.time })
    : m.inDays === 1
      ? t('hours.tomorrow', { time: m.time })
      : m.inDays < 7
        ? t('hours.onDay', { day: dayText(m.day), time: m.time })
        : t('hours.onDate', { day: dayText(m.day), date: dateText(m.date), time: m.time });

/** Why customers can't order now and when they can, or until when they can. */
export function openingText(a: Availability): string {
  if (a.accepting) {
    if (!a.closes) return t('hours.always');
    return t('hours.openUntil', { when: a.closes.inDays === 0 ? a.closes.time : momentText(a.closes) });
  }
  if (a.status === 'suspended') return t('hours.suspendedBody');
  const why =
    a.status === 'paused'
      ? t('hours.pausedBody')
      : a.cause === 'special_day' && a.note
        ? t('hours.closedFor', { name: a.note })
        : t('hours.closedBody');
  return `${why} ${a.opens ? t(a.status === 'paused' ? 'hours.resumes' : 'hours.opens', { when: momentText(a.opens) }) : t('hours.unknown')}`;
}

export const periodsText = (periods: readonly { from: string; to: string }[]): string =>
  periods.map(({ from, to }) => (from === to ? t('hours.allDay') : `${from} – ${to}`)).join(', ') ||
  t('hours.closed');

/** The week, starting on Monday, and the special days coming up. */
export function HoursCard({ hours }: { hours: z.output<typeof customerHours> }) {
  return (
    <Card>
      <Text v="h3">{t('hours.title')}</Text>
      {[1, 2, 3, 4, 5, 6, 0].map((day) => (
        <HoursRow
          key={day}
          label={dayText(day)}
          value={periodsText(hours.week.find((d) => d.day === day)?.periods ?? [])}
        />
      ))}
      {hours.specialDays.length > 0 && <Text v="label">{t('hours.special')}</Text>}
      {hours.specialDays.map((d) => (
        <HoursRow
          key={d.date}
          label={[dateText(d.date), d.name].filter(Boolean).join(' · ')}
          value={periodsText(d.periods)}
        />
      ))}
    </Card>
  );
}
const HoursRow = ({ label, value }: { label: string; value: string }) => (
  <Row style={{ alignItems: 'flex-start' }}>
    <Text style={{ flex: 1 }}>{label}</Text>
    <Text color={colors.charcoal} style={{ flex: 1.3, textAlign: 'right', fontFamily: font.semibold }}>
      {value}
    </Text>
  </Row>
);

/** Shown wherever someone would otherwise order from a closed shop. */
export const ClosedCard = ({ of: a, more }: { of: Availability; more?: string }) => (
  <Card tint={colors.orangeTint} pad={14}>
    <Row style={{ alignItems: 'flex-start' }}>
      <View style={{ flex: 1, gap: 4 }}>
        <Row>
          <OpenBadge status={a.status} />
        </Row>
        <Text v="strong">{openingText(a)}</Text>
        {a.note && a.cause !== 'special_day' && <Text>{`“${a.note}”`}</Text>}
        {more && (
          <Text v="small" color={colors.charcoal}>
            {more}
          </Text>
        )}
      </View>
    </Row>
  </Card>
);

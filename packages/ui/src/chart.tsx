import { formatMoney } from '@kiosk/utilities';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { t } from './i18n';
import { dayName } from '@kiosk/utilities/time';
import { colors, font, Text } from '.';

const weekday = (day: string) => 'SMTWTFS'.charAt(new Date(`${day}T09:00:00Z`).getUTCDay());

/** One bar per day, today in the role's colour. Tap a bar for its amount. */
export function DayBars({
  days,
  color,
  rest,
}: {
  days: { day: string; amount: number }[];
  color: string;
  rest: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const top = Math.max(...days.map((d) => d.amount), 1);
  const wide = days.length > 10;
  const shown = picked === null ? null : days[picked];
  return (
    <View style={{ gap: 6 }}>
      <Text v="tiny" accessibilityLiveRegion="polite">
        {shown ? `${dayName(`${shown.day}T09:00:00Z`)} · ${formatMoney(shown.amount)}` : t('chart.tap')}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          height: 88,
          gap: wide ? 2 : 10,
          borderBottomWidth: 1,
          borderColor: colors.line,
        }}
      >
        {days.map((d, i) => (
          <Pressable
            key={d.day}
            accessibilityRole="button"
            accessibilityLabel={`${dayName(`${d.day}T09:00:00Z`)}, ${formatMoney(d.amount)}`}
            onPress={() => setPicked(i)}
            style={{ flex: 1, height: 88, justifyContent: 'flex-end' }}
          >
            <View
              style={{
                height: d.amount ? Math.max(3, (d.amount / top) * 84) : 0,
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
                backgroundColor: i === (picked ?? days.length - 1) ? color : rest,
              }}
            />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: wide ? 2 : 10 }}>
        {days.map((d, i) => (
          <View key={d.day} style={{ flex: 1, alignItems: 'center' }}>
            <Text
              v="tiny"
              numberOfLines={1}
              style={{ fontFamily: font.medium, fontSize: 11, minWidth: 16, textAlign: 'center' }}
            >
              {wide
                ? (days.length - 1 - i) % 7 === 0
                  ? String(Number(d.day.slice(8)))
                  : ''
                : weekday(d.day)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

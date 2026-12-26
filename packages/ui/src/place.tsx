import { useMarket } from '@kiosk/api-client/market';
import { useState } from 'react';
import { Chip, Chips, ErrorText, Field, Text } from '.';
import { t } from './i18n';

/** Few enough to look through without searching. */
const FEW = 10;
const MOST = 24;

/** Picks a neighbourhood from the ones KIOSK serves in this country. */
export function EstatePick({
  label,
  value,
  onPick,
  accent = 'orange',
  error,
}: {
  label?: string;
  /** One, or several where more than one can be chosen. */
  value: string | readonly string[] | undefined;
  onPick: (estate: string) => void;
  accent?: 'dark' | 'orange' | 'green';
  error?: string | undefined;
}) {
  const { zones } = useMarket();
  const [search, setSearch] = useState('');
  const on = [value ?? []].flat();
  const words = search.trim().toLowerCase();
  const found = zones.filter((z) => `${z.estate} ${z.city}`.toLowerCase().includes(words));
  // The chosen one stays in view, so it is never a surprise what will be saved.
  const shown = [
    ...found.filter((z) => on.includes(z.estate)),
    ...found.filter((z) => !on.includes(z.estate)),
  ];
  const cities = [...new Set(shown.slice(0, MOST).map((z) => z.city))];
  const several = new Set(zones.map((z) => z.city)).size > 1;
  return (
    <>
      {label && <Text v="label">{label}</Text>}
      {zones.length > FEW && (
        <Field label={t('place.search')} value={search} onChangeText={setSearch} autoCorrect={false} />
      )}
      {cities.map((city) => (
        <Chips key={city}>
          {several && (
            <Text v="tiny" style={{ width: '100%' }}>
              {city}
            </Text>
          )}
          {shown
            .slice(0, MOST)
            .filter((z) => z.city === city)
            .map((z) => (
              <Chip
                key={z.estate}
                accent={accent}
                label={z.estate}
                on={on.includes(z.estate)}
                onPress={() => onPick(z.estate)}
              />
            ))}
        </Chips>
      ))}
      {!shown.length && <Text v="small">{t('place.none')}</Text>}
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}

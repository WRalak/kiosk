import type { ReactNode } from 'react';
import { Chip, Chips, ErrorText, Text } from '.';

/** Adds it, or takes it out if it was there. */
export const toggle = <T,>(list: readonly T[], one: T): T[] =>
  list.includes(one) ? list.filter((x) => x !== one) : [...list, one];

export function Pick<T extends string>({
  label,
  options,
  on,
  onPick,
  accent,
  error,
  children,
}: {
  label?: string;
  options: readonly { key: T; label: string }[];
  on: readonly T[];
  onPick: (key: T) => void;
  accent?: 'dark' | 'orange' | 'green';
  error?: string;
  children?: ReactNode;
}) {
  return (
    <>
      {label && <Text v="label">{label}</Text>}
      <Chips>
        {options.map((o) => (
          <Chip
            key={o.key}
            label={o.label}
            accent={accent}
            on={on.includes(o.key)}
            onPress={() => onPick(o.key)}
          />
        ))}
      </Chips>
      {error && <ErrorText>{error}</ErrorText>}
      {children}
    </>
  );
}

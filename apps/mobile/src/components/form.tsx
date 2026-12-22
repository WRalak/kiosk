import type { ReactNode } from 'react';
import { Chip, Chips, ErrorText, Text } from './ui';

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

/** Design tokens. The base palette is the brief's; tints and shades are the ones used in the designs. */
export const colors = {
  yellow: '#FFC928',
  orange: '#FF9F1C',
  green: '#168A45',
  greenDark: '#11703A',
  charcoal: '#202124',
  cream: '#F8F8F5',
  white: '#FFFFFF',
  sand: '#F1ECE0',
  line: '#E5E7EB',
  muted: '#4B5563',
  red: '#C62828',
  navy: '#263B80',
  // Status chips and notices
  greenTint: '#DDF3E6',
  orangeTint: '#FFF0DB',
  orangeText: '#B45309',
  yellowTint: '#FFF4CC',
  yellowText: '#7A5B00',
  redTint: '#FBE3E5',
  navyTint: '#E6EAF7',
} as const;

export const adminColors = {
  navy: '#1B2A5C',
  text: '#14161A',
  background: '#F4F6FA',
  surface: '#F8F9FB',
  chip: '#EEF0F3',
  line: '#E3E6EC',
} as const;

export const roleColors = {
  customer: { background: colors.orange, text: colors.charcoal },
  business: { background: colors.yellow, text: colors.charcoal },
  rider: { background: colors.green, text: colors.white },
} as const;

export const fonts = { heading: 'Plus Jakarta Sans', body: 'Inter' } as const;
export const radius = { card: 20, control: 14, controlLarge: 16, pill: 999 } as const;
export const sizes = { touch: 44, primaryButton: 52 } as const;

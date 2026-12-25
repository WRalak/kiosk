/** Design tokens. The base palette is the brief's; tints and shades are the ones used in the designs. */
export const colors = {
  yellow: '#FFC928',
  orange: '#FF8A0C',
  green: '#14853F',
  greenDark: '#11703A',
  charcoal: '#202124',
  /** The logo's lettering. */
  ink: '#0B1B2B',
  /** Behind large white words, which plain orange is too light for. */
  orangeDeep: '#E04E00',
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
  navy: '#0B1B2B',
  text: '#14161A',
  background: '#F4F6FA',
  surface: '#F8F9FB',
  chip: '#EEF0F3',
  line: '#E3E6EC',
} as const;

/** A colour for each category's round icon. White shows clearly on every one. */
export const categoryColors = {
  groceries: '#14853F',
  kiosks: '#C2410C',
  supermarkets: '#1D4ED8',
  convenience: '#0F766E',
  restaurants: '#E04E00',
  pharmacy: '#0B6E8A',
  gas: '#C62828',
  bakery: '#B26A00',
  butchery: '#D6336C',
  mama_mboga: '#2F7D32',
  fish: '#0E7490',
  drinks: '#9333EA',
  electronics: '#1971C2',
  fashion: '#7B2CBF',
  beauty: '#BE185D',
  hardware: '#57534E',
  pets: '#92400E',
  household: '#4D7C0F',
  farm: '#3F6212',
  other: '#4B5563',
} as const;

export const roleColors = {
  customer: { background: colors.orange, text: colors.charcoal },
  business: { background: colors.yellow, text: colors.charcoal },
  rider: { background: colors.green, text: colors.white },
} as const;

export const fonts = { heading: 'Satoshi', body: 'Satoshi' } as const;
export const radius = { card: 20, control: 14, controlLarge: 16, pill: 999 } as const;
export const sizes = { touch: 44, primaryButton: 52 } as const;

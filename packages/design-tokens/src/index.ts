/** Design tokens. The base palette is the brief's; tints and shades are the ones used in the designs. */
export const colors = {
  yellow: '#FFC928',
  orange: '#FF9F1C',
  green: '#168A45',
  /** Behind white words, which the brand's green is a shade too light for. */
  greenFill: '#14853F',
  greenDark: '#11703A',
  charcoal: '#202124',
  /** Behind large white words, which plain orange is too light for. */
  orangeDeep: '#E04E00',
  cream: '#F8F8F5',
  /** The warm white of the logos. */
  warm: '#FFFDF7',
  white: '#FFFFFF',
  sand: '#F1ECE0',
  line: '#E5E7EB',
  muted: '#4B5563',
  red: '#DC3545',
  /** Red words on a tint or the page, which the brand's red is a shade too light for. */
  redDark: '#B02A37',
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
  navy: '#131D42',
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
  wine: '#881337',
  beer: '#A16207',
  dress: '#A21CAF',
  fabric: '#6D28D9',
  bag: '#9A3412',
  other: '#4B5563',
} as const;

export const roleColors = {
  customer: { background: colors.orange, text: colors.charcoal, button: 'orange' },
  business: { background: colors.yellow, text: colors.charcoal, button: 'yellow' },
  rider: { background: colors.green, text: colors.white, button: 'green' },
} as const;

export const fonts = { heading: 'Plus Jakarta Sans', body: 'Inter' } as const;
export const radius = { card: 20, control: 14, controlLarge: 16, pill: 999 } as const;
export const sizes = { touch: 44, primaryButton: 52 } as const;

/**
 * The fixed facts about each country KIOSK is prepared for. Being listed here opens nothing: a country opens only
 * when staff have signed off its checks, and until then the API refuses it. What staff can change (prices, rider
 * pay, categories, languages) is in the settings, kept separately for each country.
 */
export const COUNTRY_CODES = ['KE', 'UG', 'TZ', 'RW', 'GH', 'NG'] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];
/** Where KIOSK starts. It is always open, and used when nothing says otherwise. */
export const HOME_COUNTRY: CountryCode = 'KE';

export const CURRENCY_CODES = ['KES', 'UGX', 'TZS', 'RWF', 'GHS', 'NGN'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export const LANGUAGES = {
  en: { name: 'English', ready: true },
  sw: { name: 'Kiswahili', ready: true },
  lg: { name: 'Luganda', ready: false },
  rw: { name: 'Ikinyarwanda', ready: false },
  fr: { name: 'Français', ready: false },
  ha: { name: 'Hausa', ready: false },
  yo: { name: 'Yorùbá', ready: false },
  ig: { name: 'Igbo', ready: false },
  tw: { name: 'Twi', ready: false },
  am: { name: 'አማርኛ', ready: false },
  om: { name: 'Afaan Oromoo', ready: false },
} as const;
export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [Language, ...Language[]];
/** Languages that have been translated. Staff can only switch on one of these. */
export const READY_LANGUAGES = LANGUAGE_CODES.filter((l) => LANGUAGES[l].ready);

/** How someone can pay, and who carries the money. Cash needs nobody. */
export const PAYMENT_METHODS = [
  'mpesa',
  'cash',
  'airtel',
  'mtn',
  'telecel',
  'tigo',
  'card',
  'bank',
  'ussd',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  mpesa: 'M-Pesa',
  cash: 'Cash on delivery',
  airtel: 'Airtel Money',
  mtn: 'MTN MoMo',
  telecel: 'Telecel Cash',
  tigo: 'Tigo Pesa',
  card: 'Card',
  bank: 'Bank transfer',
  ussd: 'USSD',
};
/** Methods where a prompt appears on a phone, so a phone number is needed. The others open a payment page. */
export const PROMPT_METHODS = [
  'mpesa',
  'airtel',
  'mtn',
  'telecel',
  'tigo',
] as const satisfies PaymentMethod[];

export const PAYMENT_PROVIDERS = ['mpesa', 'airtel', 'mtn', 'paystack'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export interface Country {
  code: CountryCode;
  name: string;
  currency: {
    code: CurrencyCode;
    label: string;
    /** How many of the smallest amount we count make one of the currency: 1 for shillings, 100 where cents matter. */
    minor: 1 | 100;
  };
  /** Hours ahead of UTC. None of these countries changes its clocks during the year. */
  utcOffset: number;
  /** The zone a shop there is in unless staff say otherwise. A shop's hours always follow its zone, clock changes included. */
  timeZone: string;
  phone: {
    prefix: string;
    /** The number without the country's prefix or a leading 0. */
    mobile: RegExp;
    example: string;
    hint: string;
  };
  /** What the area above a city is called there. */
  regionWord: string;
  /** Which provider carries each way to pay. `null`: nobody has built it yet, so it can't be switched on. */
  payments: Partial<Record<PaymentMethod, PaymentProvider | null>>;
  /** Emergency numbers a rider can call. */
  emergency: string[];
  /** What has to be true, and signed for by a person, before the country opens. */
  legal: string[];
}

const nine = (first: string) => new RegExp(`^${first}\\d{8}$`);

export const COUNTRIES: Record<CountryCode, Country> = {
  KE: {
    code: 'KE',
    name: 'Kenya',
    currency: { code: 'KES', label: 'KSh', minor: 1 },
    utcOffset: 3,
    timeZone: 'Africa/Nairobi',
    phone: {
      prefix: '254',
      mobile: nine('[17]'),
      example: '0712 345 678',
      hint: 'Enter a Kenyan number: 07XX, 01XX or +254',
    },
    regionWord: 'County',
    payments: { mpesa: 'mpesa', airtel: 'airtel', card: 'paystack', cash: null },
    emergency: ['999', '112'],
    legal: [
      'Data Protection Act 2019: registered with the ODPC',
      'KRA tax registration and eTIMS invoicing',
      'County business permit',
      'Rider insurance and NTSA licences checked',
    ],
  },
  UG: {
    code: 'UG',
    name: 'Uganda',
    currency: { code: 'UGX', label: 'USh', minor: 1 },
    utcOffset: 3,
    timeZone: 'Africa/Kampala',
    phone: {
      prefix: '256',
      mobile: nine('7'),
      example: '0772 345 678',
      hint: 'Enter a Ugandan number: 07XX or +256',
    },
    regionWord: 'District',
    payments: { mtn: 'mtn', airtel: 'airtel', card: null, cash: null },
    emergency: ['999', '112'],
    legal: [
      'Data Protection and Privacy Act 2019: registered with the PDPO',
      'URA tax registration and EFRIS invoicing',
      'Local trading licence',
    ],
  },
  TZ: {
    code: 'TZ',
    name: 'Tanzania',
    currency: { code: 'TZS', label: 'TSh', minor: 1 },
    utcOffset: 3,
    timeZone: 'Africa/Dar_es_Salaam',
    phone: {
      prefix: '255',
      mobile: nine('[67]'),
      example: '0754 345 678',
      hint: 'Enter a Tanzanian number: 06XX, 07XX or +255',
    },
    regionWord: 'Region',
    payments: { mpesa: null, tigo: null, airtel: 'airtel', card: null, cash: null },
    emergency: ['112'],
    legal: [
      'Personal Data Protection Act 2022: registered with the PDPC',
      'TRA tax registration and EFD receipts',
      'BRELA registration and local business licence',
    ],
  },
  RW: {
    code: 'RW',
    name: 'Rwanda',
    currency: { code: 'RWF', label: 'FRw', minor: 1 },
    utcOffset: 2,
    timeZone: 'Africa/Kigali',
    phone: {
      prefix: '250',
      mobile: nine('7'),
      example: '0788 345 678',
      hint: 'Enter a Rwandan number: 07XX or +250',
    },
    regionWord: 'District',
    payments: { mtn: 'mtn', airtel: 'airtel', card: null, cash: null },
    emergency: ['112'],
    legal: [
      'Law 058/2021 on personal data: registered with the NCSA',
      'RRA tax registration and EBM invoicing',
      'RDB registration',
    ],
  },
  GH: {
    code: 'GH',
    name: 'Ghana',
    currency: { code: 'GHS', label: 'GH₵', minor: 100 },
    utcOffset: 0,
    timeZone: 'Africa/Accra',
    phone: {
      prefix: '233',
      mobile: nine('[25]'),
      example: '024 345 6789',
      hint: 'Enter a Ghanaian number: 02X, 05X or +233',
    },
    regionWord: 'Region',
    payments: { mtn: 'mtn', telecel: 'paystack', card: 'paystack', cash: null },
    emergency: ['112', '191'],
    legal: [
      'Data Protection Act 2012: registered with the DPC',
      'GRA tax registration and e-VAT invoicing',
      'Registrar of Companies and local permit',
    ],
  },
  NG: {
    code: 'NG',
    name: 'Nigeria',
    currency: { code: 'NGN', label: '₦', minor: 1 },
    utcOffset: 1,
    timeZone: 'Africa/Lagos',
    phone: {
      prefix: '234',
      mobile: /^[789]\d{9}$/,
      example: '0803 345 6789',
      hint: 'Enter a Nigerian number: 07XX, 08XX, 09XX or +234',
    },
    regionWord: 'State',
    payments: { bank: 'paystack', card: 'paystack', ussd: 'paystack', cash: null },
    emergency: ['112', '199'],
    legal: [
      'Data Protection Act 2023: registered with the NDPC',
      'FIRS tax registration and VAT',
      'CAC registration and state permits',
    ],
  },
};

/** The checks a person signs before a country opens. */
export const LAUNCH_CHECKS = ['payments', 'legal', 'tax', 'operations', 'languages'] as const;
export type LaunchCheck = (typeof LAUNCH_CHECKS)[number];

let read: () => CountryCode = () => HOME_COUNTRY;
/**
 * The country the code is working for right now. Money, dates and phone numbers all ask this instead of assuming
 * Kenya. The API answers from the request, a phone app from the market it is in.
 */
export const here = (): Country => COUNTRIES[read()];
export const setHere = (which: () => CountryCode): void => void (read = which);

/** The country a full number, such as 254712345678, belongs to. */
export const countryOfPhone = (phone: string): CountryCode | undefined =>
  COUNTRY_CODES.find((c) => {
    const { prefix, mobile } = COUNTRIES[c].phone;
    return phone.startsWith(prefix) && mobile.test(phone.slice(prefix.length));
  });

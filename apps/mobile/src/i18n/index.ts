import { en } from './en';

export type Key = keyof typeof en;
const languages: { en: Record<Key, string> } = { en };
const language: keyof typeof languages = 'en';

/** t('otp.sentTo', { phone }) fills in {phone}. */
export function t(key: Key, values: Record<string, string | number> = {}): string {
  // A word the server added after this app was built shows as itself instead of breaking the page.
  const words = (languages[language] as Partial<Record<Key, string>>)[key] ?? key;
  return words.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}
export const countItems = (n: number) => (n === 1 ? t('items.one') : t('items.many', { n }));

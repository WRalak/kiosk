import { addWords, type SharedKey } from '@kiosk/ui/i18n';
import { words } from './words';

export type Key = SharedKey | keyof typeof words;
/** Shared words and this app's own. */
export const t = addWords(words);
export const countItems = (n: number) => (n === 1 ? t('items.one') : t('items.many', { n }));

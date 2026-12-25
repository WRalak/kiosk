import { addWords, type SharedKey } from '@kiosk/ui/i18n';
import { words } from './words';
import { wordsSw } from './words.sw';

export type Key = SharedKey | keyof typeof words;
/** Shared words and this app's own. */
export const t = addWords(words, wordsSw);
export const makeText = (days: number) =>
  days === 1 ? t('product.makeOne') : t('product.makeDays', { n: days });
export const countItems = (n: number) => (n === 1 ? t('items.one') : t('items.many', { n }));

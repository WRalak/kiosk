import { addWords, type SharedKey } from '@kiosk/ui/i18n';
import { words } from './words';
import { wordsSw } from './words.sw';

export type Key = SharedKey | keyof typeof words;
/** Shared words and this app's own. */
export const t = addWords(words, wordsSw);

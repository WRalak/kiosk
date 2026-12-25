import { useSettings } from '@kiosk/api-client/settings';
import { afterEach, describe, expect, it } from 'vitest';
import { words as business } from '../../../apps/business/src/words';
import { wordsSw as businessSw } from '../../../apps/business/src/words.sw';
import { words as customer } from '../../../apps/customer/src/words';
import { wordsSw as customerSw } from '../../../apps/customer/src/words.sw';
import { words as rider } from '../../../apps/rider/src/words';
import { wordsSw as riderSw } from '../../../apps/rider/src/words.sw';
import { addWords, t } from '../src/i18n';
import { shared } from '../src/words';
import { sharedSw } from '../src/words.sw';

const FILES: [string, Record<string, string>, Record<string, string>][] = [
  ['shared', shared, sharedSw],
  ['customer', customer, customerSw],
  ['business', business, businessSw],
  ['rider', rider, riderSw],
];
/** What a person must approve before it is shown in another language: money rules, the law, privacy and safety. */
const HELD =
  /^(safety|delete|deleted|privacy|refund\.(title|amount|requested|approved|declined|paid)|cash|earn\.(available|owed|lessCash|toYou|when|withdraw|minimum|cash|holding|collected|payouts)|payout|sales|grow|profile\.terms|welcome\.terms|account\.(policy|delete)|phone\.privacy|product\.(adult|prescription)|products\.(age|prescription)|checkout\.(adult|unsure|cash|mpesa)|pay\.(test|enterPin|waiting|stillWaiting|failed|notStarted|retry|cash|page|openPage|finishPage)|paid\.(title|receipt|noReceipt|status)|apply\.(riderPay|riderRules|tillNote|paidTo)|ride\.(share|cash|suspended|collect)|job\.(cash|confirmCash|how|handIn|earned)|failed\.(unsafe|return)|rewards\.(credit|kind|expiry|redeem|minimum)|sell\.code)/;

afterEach(() => useSettings.getState().set({ language: 'en' }));

describe.each(FILES)('Kiswahili for %s', (_name, en, sw) => {
  it('fills in the same blanks as the English', () => {
    const blanks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const wrong = Object.entries(sw).filter(([k, text]) => `${blanks(text)}` !== `${blanks(en[k]!)}`);
    expect(wrong).toEqual([]);
  });
  it('leaves out what a person has to approve first', () => {
    expect(Object.keys(sw).filter((k) => HELD.test(k))).toEqual([]);
  });
});

it('leaves the first pages about pay and money in English until a person approves them', () => {
  const money: [Record<string, string>, string[]][] = [
    [customerSw, ['tour.4']],
    [businessSw, ['tour.5', 'tour.6Body']],
    [riderSw, ['tour.1', 'tour.2', 'tour.5', 'tour.6']],
  ];
  for (const [sw, keys] of money)
    for (const key of keys) expect(Object.keys(sw).filter((k) => k.startsWith(key))).toEqual([]);
});

it('follows the language chosen, and shows English where a word is missing', () => {
  expect(t('common.close')).toBe('Close');
  useSettings.getState().set({ language: 'sw' });
  expect(t('common.close')).toBe('Funga');
  expect(t('otp.sentTo', { phone: '0712' })).toBe('Imetumwa kwa 0712.');
  expect(t('delete.button')).toBe(shared['delete.button']);
});

it('never mixes one app’s English with another’s Kiswahili', () => {
  const own = addWords({ 'common.back': 'Leave' }, {});
  useSettings.getState().set({ language: 'sw' });
  expect(own('common.back')).toBe('Leave');
});

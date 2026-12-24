import { expect, it } from 'vitest';
import { forgetDrafts, readDraft } from '../src/draft';
import { disk } from '../testing/storage';

it('ignores a damaged draft', () => expect(readDraft('{"form":')).toBeNull());

it('drops half-finished products on signing out', async () => {
  disk.set('kiosk.draft.product.new', '{}');
  disk.set('kiosk.other', '1');
  await forgetDrafts();
  expect([...disk.keys()]).toContain('kiosk.other');
  expect(disk.has('kiosk.draft.product.new')).toBe(false);
});

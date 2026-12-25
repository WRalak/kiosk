import { readdirSync } from 'node:fs';
import { PHOTO_CREDITS } from '@kiosk/design-tokens/photos';
import { expect, it } from 'vitest';
import { goodOf } from '../src/goods';

it.each([
  ['Brookside Milk', 'milk'],
  ['Maziwa ya Mama', 'milk'],
  ['Jogoo Maize Flour 2kg', 'flour'],
  ['Beef Samosa ×3', 'samosa'],
  ['Chicken Pilau', 'pilau'],
  ['Beef Biryani', 'biryani'],
  ['Mahamri ×5', 'mandazi'],
  ['Fresh passion juice', 'juice'],
  ['Royco Mchuzi Mix', 'spice'],
  ['Cooking oil 1L', 'oil'],
  ['Beef, bone in', 'beef'],
  ['MAYAI', 'eggs'],
])('%s is shown as %s', (name, good) => expect(goodOf(name)).toBe(good));

it.each([
  'Chocolate milk',
  'Milk Chocolate 40g',
  'Body milk lotion',
  'Banana crisps',
  'Egg tray holder',
  'Coffee machine',
  'Engine oil',
  'Coconut oil',
  'Goat meat 1 kg',
  'Gas refill',
  'Amoxicillin 500mg',
  'Steakhouse voucher',
])('%s gets no example, because none is right', (name) => expect(goodOf(name)).toBeNull());

it('names the photographer of every photo in the apps', () => {
  const files = readdirSync(new URL('../assets/goods', import.meta.url)).map((f) => f.replace('.webp', ''));
  expect(PHOTO_CREDITS.map((c) => c.photo).sort()).toEqual(files.sort());
  for (const c of PHOTO_CREDITS) {
    expect(c.by).not.toBe('');
    expect(c.link).toMatch(/^https:\/\/www\.flickr\.com\/photos\//);
  }
});

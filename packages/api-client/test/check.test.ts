import { productBody } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { problems } from '../src/check';

describe('checking a form before it is sent', () => {
  const good = {
    name: 'Butter',
    section: 'Dairy',
    description: '',
    price: 320,
    wasPrice: null,
    variants: [],
    addons: [],
    lowStockAt: 5,
    image: null,
    prescription: false,
    ageRestricted: false,
    stock: 3,
  };
  it('names the fields that are wrong, using the same rules as the server', () => {
    expect(problems(productBody, good)).toEqual({});
    expect(Object.keys(problems(productBody, { ...good, name: '', price: Number.NaN })).sort()).toEqual([
      'name',
      'price',
    ]);
  });
});

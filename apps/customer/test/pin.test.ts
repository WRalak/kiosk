import { describe, expect, it } from 'vitest';
import { readPin } from '@/lib/pin';

describe('a location someone shared', () => {
  const nyali = { lat: -4.0219, lng: 39.7165 };
  it('is read from WhatsApp, Google Maps, a phone’s own maps, or the numbers alone', () => {
    for (const text of [
      'https://maps.google.com/?q=-4.0219,39.7165',
      'Location: https://maps.google.com/maps?q=-4.0219%2C39.7165&z=17&hl=en',
      'https://www.google.com/maps/search/?api=1&query=-4.0219,39.7165',
      'https://www.google.com/maps/@-4.0219,39.7165,17z',
      'geo:-4.0219,39.7165?z=17',
      ' -4.0219, 39.7165 ',
    ])
      expect(readPin(text), text).toEqual(nyali);
  });
  it('is the place itself, not where the map was looking', () => {
    const link = 'https://www.google.com/maps/place/X/@-4.05,39.68,15z/data=!3m1!4b1!4m6!3d-4.0219!4d39.7165';
    expect(readPin(link)).toEqual(nyali);
  });
  it('is nothing when there is no place in it', () => {
    for (const text of [
      '',
      'Nyali, near the post office',
      'https://maps.app.goo.gl/abc123',
      '100% -4',
      '999.5,999.5',
    ])
      expect(readPin(text), text).toBeNull();
  });
});

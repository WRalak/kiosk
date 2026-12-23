import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { shrink } from '../src/services/photos';

/** A phone-sized photo with the place it was taken written inside. */
const photo = () =>
  sharp({
    create: {
      width: 3000,
      height: 2250,
      channels: 3,
      noise: { type: 'gaussian', mean: 128, sigma: 12 },
      background: '#888',
    },
  })
    .withExif({ IFD0: { Make: 'TestPhone' }, IFD3: { GPSLatitude: '4/1 1/1 1/1', GPSLatitudeRef: 'S' } })
    .jpeg({ quality: 90 })
    .toBuffer();

describe('product photos', () => {
  it('lose the camera’s hidden details and most of their size', async () => {
    const original = await photo();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    for (const [size, side] of [
      ['small', 480],
      ['large', 1080],
    ] as const) {
      const meta = await sharp(await shrink(original, size)).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: side });
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
    }
  });

  it('are never enlarged, and a file that only looks like a photo is refused', async () => {
    const tiny = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    expect((await sharp(await shrink(tiny, 'large')).metadata()).width).toBe(60);
    await expect(shrink(Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), 'small')).rejects.toThrow();
  });
});

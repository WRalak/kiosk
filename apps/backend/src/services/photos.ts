import sharp from 'sharp';
import { PHOTO_WIDTHS, type PhotoSize } from '@kiosk/shared-types';
import type { Storage } from './storage';

// The server has orders to take; photos can wait their turn.
sharp.concurrency(1);
sharp.cache(false);
const MAX_PIXELS = 50_000_000;
const AT_ONCE = 2;

const PHOTO_SIZES = Object.keys(PHOTO_WIDTHS) as PhotoSize[];
export const photoSize = (asked: unknown): PhotoSize | null =>
  asked === undefined ? 'large' : (PHOTO_SIZES.find((s) => s === asked) ?? null);

/** Smaller, and without anything the camera wrote in the file, such as where the photo was taken. */
export async function shrink(original: Buffer, size: PhotoSize): Promise<Buffer> {
  return sharp(original, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({
      width: PHOTO_WIDTHS[size],
      height: PHOTO_WIDTHS[size],
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: { tiny: 60, small: 70, large: 76 }[size] })
    .toBuffer();
}

const making = new Map<string, Promise<Buffer | null>>();
let running = 0;
const waiting: (() => void)[] = [];

/** Made the first time someone asks, then kept beside the original. Null if the file isn't a photo. */
export async function photoFor(storage: Storage, key: string, size: PhotoSize): Promise<Buffer | null> {
  const copy = `${key}.${size}.webp`;
  if ((await storage.size(copy)) !== null) return storage.get(copy);
  const now = making.get(copy);
  if (now) return now;
  const work = make(storage, key, copy, size).finally(() => making.delete(copy));
  making.set(copy, work);
  return work;
}

async function make(storage: Storage, key: string, copy: string, size: PhotoSize): Promise<Buffer | null> {
  while (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    const original = await storage.get(key);
    const photo = await shrink(original, size).catch(() => null);
    if (photo) await storage.put(copy, photo, 'image/webp');
    return photo;
  } finally {
    running--;
    waiting.shift()?.();
  }
}

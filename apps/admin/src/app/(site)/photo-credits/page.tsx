import type { Metadata } from 'next';
import { PHOTO_CREDITS, PHOTO_LICENCE } from '@kiosk/design-tokens/photos';

export const metadata: Metadata = { title: 'Photo credits' };

export default function PhotoCredits() {
  return (
    <>
      <h1 className="mb-4 text-4xl">Photo credits</h1>
      <p>
        Until a shop adds its own photos, the KIOSK apps show an example. These are the people who took them.
        Each photo is used under the{' '}
        <a className="underline underline-offset-2" href={PHOTO_LICENCE.link}>
          {PHOTO_LICENCE.name}
        </a>{' '}
        licence, and was cropped and made smaller. The photographers have no connection with KIOSK.
      </p>
      <ul>
        {PHOTO_CREDITS.map((c) => (
          <li key={c.photo}>
            <span className="capitalize">{c.photo}</span>:{' '}
            <a className="underline underline-offset-2" href={c.link}>
              {c.title}
            </a>{' '}
            by {c.by}
          </li>
        ))}
      </ul>
    </>
  );
}

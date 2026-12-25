'use client';

import { here } from '@kiosk/shared-types';
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { googleZoom, type View } from '@/lib/live-map';

/** The few parts of Google's library that are used here. */
interface GoogleMap {
  moveCamera(to: { center: { lat: number; lng: number }; zoom: number }): void;
  addListener(event: 'tilesloaded', run: () => void): { remove(): void };
}
type MapClass = new (el: HTMLElement, options: Record<string, unknown>) => GoogleMap;
declare global {
  interface Window {
    google?: { maps: { importLibrary(name: 'maps'): Promise<{ Map: MapClass }> } };
    kioskMapReady?: () => void;
    /** Google calls this when it refuses the key, which can be after the map has been drawn. */
    gm_authFailure?: () => void;
  }
}

const refused = new Set<() => void>();
let wasRefused = false;
let library: Promise<MapClass> | undefined;
/** Google's library, asked for once for each time the console is opened and never before a map is shown. */
const load = (key: string) =>
  (library ??= new Promise<void>((done, fail) => {
    window.kioskMapReady = done;
    window.gm_authFailure = () => {
      wasRefused = true;
      refused.forEach((tell) => tell());
    };
    const script = document.createElement('script');
    const query = new URLSearchParams({
      key,
      v: 'quarterly',
      loading: 'async',
      callback: 'kioskMapReady',
      language: 'en',
      region: here().code,
      // Google is told which site asks, and not which page of the console.
      auth_referrer_policy: 'origin',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    script.onerror = () => {
      script.remove();
      // The next map tries again.
      library = undefined;
      fail(new Error('Google Maps can’t be reached'));
    };
    document.head.append(script);
  })
    .then(() => window.google!.maps.importLibrary('maps'))
    .then((maps) => maps.Map));

export type Streets = 'off' | 'loading' | 'on' | 'refused' | 'unreachable';

/**
 * Google's streets, under the console's own markers. Google is given only the area on the screen: no rider, customer or
 * order. It takes no clicks itself, so moving, zooming and the keyboard work the same with it and without it.
 */
export function GoogleStreets({
  apiKey,
  view,
  size,
  onState,
}: {
  apiKey: string;
  view: View;
  size: string;
  onState: (state: Streets) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleMap>(null);
  const camera = (v: View) => ({ center: { lat: v.lat, lng: v.lng }, zoom: googleZoom(v.scale) });
  const say = useEffectEvent(onState);
  const make = useEffectEvent((Map: MapClass) => {
    const made = new Map(box.current!, {
      ...camera(view),
      disableDefaultUI: true,
      gestureHandling: 'none',
      keyboardShortcuts: false,
      clickableIcons: false,
      isFractionalZoomEnabled: true,
      backgroundColor: '#ede7d9',
      // Other businesses' pins would be mistaken for KIOSK's.
      styles: ['poi', 'transit'].map((featureType) => ({
        featureType,
        elementType: 'labels',
        stylers: [{ visibility: 'off' }],
      })),
    });
    map.current = made;
    const first = made.addListener('tilesloaded', () => {
      first.remove();
      if (!wasRefused) say('on');
    });
  });
  useEffect(() => {
    let over = false;
    const no = () => say('refused');
    refused.add(no);
    if (wasRefused) no();
    else
      load(apiKey).then(
        (Map) => over || wasRefused || make(Map),
        () => over || say('unreachable'),
      );
    return () => {
      over = true;
      refused.delete(no);
      map.current = null;
    };
  }, [apiKey]);
  useLayoutEffect(() => {
    map.current?.moveCamera(camera(view));
  }, [view, size]);
  return <div ref={box} className="absolute inset-0" />;
}

'use client';

import { useCallback, useMemo, useState } from 'react';
import { fit, northing, zoom } from '@/lib/live-map';
import { useMapsKey, useZones } from './country';
import { GoogleStreets, type Streets } from './google-map';

const W = 640;
const H = 340;
/** One place, among the estates around it. With a Google Maps key the streets are under it. */
export function PinMap({ pin, name }: { pin: { lng: number; lat: number }; name: string }) {
  const mapsKey = useMapsKey();
  const zones = useZones();
  const [streets, setStreets] = useState<Streets>(mapsKey ? 'loading' : 'off');
  const near = useMemo(
    () =>
      zones
        .map((z) => ({ ...z, far: Math.hypot(z.lng - pin.lng, z.lat - pin.lat) }))
        .sort((a, b) => a.far - b.far)
        .slice(0, 6),
    [zones, pin],
  );
  const [view, setView] = useState(() =>
    fit([[pin.lng, pin.lat], ...near.slice(0, 3).map((z) => [z.lng, z.lat] as const)], W, H),
  );
  const x = (lng: number) => W / 2 + (lng - view.lng) * view.scale;
  const y = (lat: number) => H / 2 - (northing(lat) - northing(view.lat)) * view.scale;
  const onState = useCallback((s: Streets) => setStreets(s), []);
  const google = streets === 'on';
  return (
    <div className="card p-3">
      <div className="relative overflow-hidden rounded-xl">
        {mapsKey && (streets === 'loading' || google) && (
          <GoogleStreets apiKey={mapsKey} view={view} size={`${W} ${H}`} onState={onState} />
        )}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${name} on the map, nearest to ${near[0]?.estate ?? 'no estate KIOSK serves'}`}
          className="pointer-events-none relative block w-full"
        >
          <rect width={W} height={H} fill={google ? 'transparent' : '#ede7d9'} />
          {!google &&
            near
              .filter((z) => y(z.lat) < H && y(z.lat) > 24)
              .map((z) => (
                <g key={z.estate}>
                  <circle cx={x(z.lng)} cy={y(z.lat)} r="4" fill="#4b5563" />
                  <text
                    x={x(z.lng)}
                    y={y(z.lat) - 10}
                    textAnchor="middle"
                    fontSize="14"
                    fontWeight="600"
                    fill="#4b5563"
                    stroke="#ede7d9"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {z.estate}
                  </text>
                </g>
              ))}
          <g transform={`translate(${x(pin.lng)} ${y(pin.lat)})`}>
            <path
              d="M0 0C-5 -9 -13 -15 -13 -24a13 13 0 1 1 26 0c0 9 -8 15 -13 24z"
              fill="#c62828"
              stroke="#fff"
              strokeWidth="2"
            />
            <circle cy="-24" r="5" fill="#fff" />
          </g>
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-small" onClick={() => setView((v) => zoom(v, 1.6))}>
          Closer
        </button>
        <button type="button" className="btn btn-small" onClick={() => setView((v) => zoom(v, 1 / 1.6))}>
          Further
        </button>
        <a
          className="btn btn-small"
          href={`https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open in Google Maps
        </a>
        <span className="text-[13px] text-muted tabular-nums">
          {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
        </span>
      </div>
    </div>
  );
}

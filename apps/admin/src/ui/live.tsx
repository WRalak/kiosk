'use client';

import { COAST, here } from '@kiosk/shared-types';
import type { adminLive, AdminNow, Tracking } from '@kiosk/validation';
import { Maximize, Minus, Plus } from 'lucide-react';
import Link from 'next/link';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { z } from 'zod';
import { ago, past, words } from '@/lib/format';
import {
  fit,
  freshness,
  northing,
  pan,
  riderState,
  STAGE,
  zoom,
  type RiderState,
  type View,
} from '@/lib/live-map';
import { useMapsKey, useZones } from './country';
import { toast } from './toast';
import { GoogleStreets, type Streets } from './google-map';
import { LiveCard, type Pick } from './live-card';
import { useLive, type FreeRider } from './live-link';
import { OrderFeed } from './order-feed';
import { Chip, Section, Table } from './parts';
import { LiveChip } from './updates';

/** One marker for each state. They differ in shape as well as colour. */
const MARK = {
  available: <circle r="8" fill="#fff" stroke="#168a45" strokeWidth="5" />,
  collecting: (
    <rect
      x="-8"
      y="-8"
      width="16"
      height="16"
      rx="2"
      transform="rotate(45)"
      fill="#2f4bab"
      stroke="#fff"
      strokeWidth="2.5"
    />
  ),
  delivering: (
    <>
      <circle r="12" fill="#168a45" stroke="#fff" strokeWidth="2.5" />
      <path d="M-4 -5.5 L6 0 L-4 5.5 Z" fill="#fff" />
    </>
  ),
  delayed: (
    <>
      <path
        d="M0 -14 L14 11 L-14 11 Z"
        fill="#dc3545"
        stroke="#fff"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M0 -5 V3 M0 6.5 V7" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  pickup: (
    <path
      d="M-8 8 V-2 L0 -9 L8 -2 V8 Z"
      fill="#202124"
      stroke="#ffc928"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
  ),
  customer: (
    <>
      <path d="M0 10 C-9 0 -8 -10 0 -10 C8 -10 9 0 0 10 Z" fill="#ff9f1c" stroke="#fff" strokeWidth="2" />
      <circle cy="-3" r="2.5" fill="#fff" />
    </>
  ),
  unassigned: (
    <>
      <rect x="-9" y="-9" width="18" height="18" rx="3" fill="#ffc928" stroke="#202124" strokeWidth="2.5" />
      <text textAnchor="middle" y="5" fontSize="14" fontWeight="800" fill="#202124">
        ?
      </text>
    </>
  ),
  failed: (
    <>
      <path d="M-7 -7 L7 7 M7 -7 L-7 7" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
      <path d="M-7 -7 L7 7 M7 -7 L-7 7" stroke="#dc3545" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
} satisfies Record<string, ReactNode>;
type Kind = keyof typeof MARK;
const LAYERS: [Kind, string][] = [
  ['available', 'Available rider'],
  ['collecting', 'Rider collecting'],
  ['delivering', 'Rider delivering'],
  ['delayed', 'Delayed delivery'],
  ['pickup', 'Business pickup'],
  ['customer', 'Customer'],
  ['unassigned', 'No rider yet'],
  ['failed', 'Failed today'],
];
const SAYS: Record<RiderState, string> = {
  available: 'available',
  collecting: 'collecting',
  delivering: 'delivering',
  delayed: 'late',
};

/** What is under the markers, when it isn't streets. */
const SKETCH = 'A sketch with neighbourhoods, not streets. ';
const GROUND: Record<Streets, string> = {
  off: SKETCH,
  loading: SKETCH,
  on: '',
  refused: `${SKETCH}Google refused the map key, so check it in Google Cloud. `,
  unreachable: `${SKETCH}Google Maps can’t be reached right now. `,
};

interface Marker {
  key: string;
  kind: Kind;
  lng: number;
  lat: number;
  label: string;
  name?: string;
  old?: boolean;
  pick: Pick;
}
type LiveData = z.output<typeof adminLive>;

/**
 * Everything moving right now. Positions are the ones phones sent and are never filled in between: one older than a
 * minute is faded and dated, and after five the rider leaves the map and is listed below it instead.
 */
export function Live({
  live,
  orders,
  aside,
  mayReveal,
  asOf,
  height = 520,
  ridersOnly = false,
  lists = true,
}: {
  live: LiveData;
  /** The orders that moved last, beside the map. */
  orders?: AdminNow['orders'];
  /** Beside the map and the orders on a wide screen, and above them on a narrow one. */
  aside?: ReactNode;
  mayReveal: boolean;
  /** The server's time when it answered. */
  asOf: number;
  height?: number;
  ridersOnly?: boolean;
  lists?: boolean;
}) {
  const [moved, setMoved] = useState<Record<string, Tracking>>({});
  const [roaming, setRoaming] = useState<Record<string, FreeRider & { at: string }>>({});
  const [pick, setPick] = useState<Pick | null>(null);
  const [off, setOff] = useState<Kind[]>([]);
  const mapsKey = useMapsKey();
  const [streets, setStreets] = useState<Streets>(mapsKey ? 'loading' : 'off');
  const [now, setNow] = useState(asOf);
  const [of, setOf] = useState(live);
  // The server's own answer is newer than any message that came before it.
  if (of !== live) {
    setOf(live);
    setMoved({});
    setRoaming({});
  }
  const follow = useMemo(
    () => ({
      tracking: (t: Tracking) => setMoved((m) => ({ ...m, [t.orderId]: t })),
      rider: (r: FreeRider) =>
        setRoaming((m) => ({ ...m, [r.riderId]: { ...r, at: new Date().toISOString() } })),
    }),
    [],
  );
  const link = useLive(follow);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  const deliveries = live.deliveries.map((d) => ({
    ...d,
    tracking: moved[d.tracking.orderId] ?? d.tracking,
  }));
  const free = live.free.map((f) => {
    const m = roaming[f.riderId];
    return m?.status === 'online' ? { ...f, lng: m.lng, lat: m.lat, seenAt: m.at } : f;
  });
  const markers: Marker[] = [];
  const lost: { id: string; name: string; seenAt: string | null; doing: string }[] = [];
  if (!ridersOnly) {
    for (const x of live.failed)
      markers.push({
        key: `x${x.orderId}`,
        kind: 'failed',
        lng: x.lng,
        lat: x.lat,
        label: `Order ${x.order}, failed: ${x.why}`,
        pick: { kind: 'order', id: x.orderId },
      });
    for (const { order, tracking: t } of deliveries) {
      const to = { pick: { kind: 'order' as const, id: t.orderId } };
      markers.push(
        { key: `p${t.orderId}`, kind: 'pickup', ...t.pickup, label: `Pickup for order ${order}`, ...to },
        { key: `c${t.orderId}`, kind: 'customer', ...t.drop, label: `Customer of order ${order}`, ...to },
      );
    }
    for (const w of live.waiting)
      if (w.lng !== null && w.lat !== null)
        markers.push({
          key: `w${w.orderId}`,
          kind: 'unassigned',
          lng: w.lng,
          lat: w.lat,
          label: `Order ${w.order} at ${w.business}, no rider for ${ago(w.since, now)}`,
          pick: { kind: 'order', id: w.orderId },
        });
  }
  const place = (
    id: string,
    name: string,
    kind: RiderState,
    at: { lng: number | null; lat: number | null } | null,
    seenAt: string | null,
    doing: string,
  ) => {
    const how = freshness(seenAt, now);
    if (!at || at.lng === null || at.lat === null || how === 'gone')
      return void lost.push({ id, name, seenAt, doing });
    markers.push({
      key: `r${id}`,
      kind,
      lng: at.lng,
      lat: at.lat,
      name: name.split(' ')[0]!,
      old: how === 'old',
      label: `${name}, ${SAYS[kind]}${how === 'old' ? `, last seen ${ago(seenAt!, now)} ago` : ''}`,
      pick: { kind: 'rider', id },
    });
  };
  for (const f of free) place(f.riderId, f.rider, 'available', f, f.seenAt, 'available');
  // One rider may carry several orders, and is drawn once.
  const seen = new Set<string>();
  for (const d of deliveries) {
    if (seen.has(d.riderId)) continue;
    seen.add(d.riderId);
    place(d.riderId, d.rider, riderState(d, now), d.tracking.rider, d.tracking.at, `order #${d.order}`);
  }
  const count = (kind: Kind) => markers.filter((m) => m.kind === kind).length;
  const simulated = deliveries.some((d) => d.tracking.simulated);

  return (
    <>
      <div
        className={`mb-5 grid items-start gap-4 ${
          !(orders || pick)
            ? ''
            : aside
              ? 'lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_21rem_17rem]'
              : 'xl:grid-cols-[minmax(0,1fr)_22rem]'
        }`}
      >
        <section aria-label="Live map" className="card">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2>{ridersOnly ? 'Riders now' : 'Live map'}</h2>
            <LiveChip state={link} simulated={simulated} />
          </div>
          <Map
            height={height}
            markers={markers.filter((m) => !off.includes(m.kind))}
            routes={ridersOnly ? [] : deliveries.map((d) => d.tracking)}
            chosen={pick}
            mapsKey={mapsKey}
            streets={streets}
            onStreets={setStreets}
            onPick={setPick}
            layers={
              <fieldset className="mt-2 flex flex-wrap gap-1.5">
                <legend className="sr-only">Show on the map</legend>
                {LAYERS.filter(([k]) => !ridersOnly || k in SAYS).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={!off.includes(kind)}
                    onClick={() =>
                      setOff((o) => (o.includes(kind) ? o.filter((k) => k !== kind) : [...o, kind]))
                    }
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold ${
                      off.includes(kind)
                        ? 'border-line text-muted line-through opacity-70'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <svg viewBox="-16 -16 32 32" width="18" height="18" aria-hidden>
                      {MARK[kind]}
                    </svg>
                    {label}
                    <span className="tabular-nums">{count(kind)}</span>
                  </button>
                ))}
              </fieldset>
            }
          />
          <p className="mt-2 text-xs text-muted">
            {GROUND[streets]}A faded marker is a position over a minute old. Riders are located only while
            they are online, and looking at this map is recorded.
          </p>
          {lost.length > 0 && (
            <p className="mt-2 text-[13px]">
              <strong>Not on the map, because there is no position from the last 5 minutes: </strong>
              {lost.map((l, i) => (
                <span key={l.id}>
                  {i > 0 && ', '}
                  <button type="button" className="link" onClick={() => setPick({ kind: 'rider', id: l.id })}>
                    {l.name}
                  </button>{' '}
                  ({l.doing}, {l.seenAt ? `seen ${ago(l.seenAt, now)} ago` : 'none sent'})
                </span>
              ))}
            </p>
          )}
        </section>
        {pick ? (
          <LiveCard pick={pick} version={live} mayReveal={mayReveal} onPick={setPick} />
        ) : (
          orders && <OrderFeed orders={orders} onPick={(id) => setPick({ kind: 'order', id })} />
        )}
        {aside && <div className="max-xl:order-first max-xl:col-span-full">{aside}</div>}
      </div>
      {lists && !ridersOnly && <Deliveries deliveries={deliveries} now={now} />}
      {lists && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {!ridersOnly && (
            <Section title="Orders waiting for a rider">
              <Table
                cols={['Order', 'From', 'To', 'Waiting']}
                count={live.waiting.length}
                empty="None. Every trip has a rider."
              >
                {live.waiting.map((w) => (
                  <tr key={w.orderId}>
                    <td className="font-bold">
                      <Link className="link" href={`/orders/${w.orderId}`}>
                        #{w.order}
                      </Link>
                    </td>
                    <td>{w.business}</td>
                    <td>{w.to}</td>
                    <td className="whitespace-nowrap">{ago(w.since, now)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}
          <Section title="Available riders">
            <Table
              cols={['Rider', 'Vehicle', 'Last position']}
              count={free.length}
              empty="No available riders."
            >
              {free.map((f) => (
                <tr key={f.riderId}>
                  <td className="font-semibold">
                    <Link className="link" href={`/riders/${f.riderId}`}>
                      {f.rider}
                    </Link>
                  </td>
                  <td>{words(f.vehicle)}</td>
                  <td className="whitespace-nowrap">{f.seenAt ? past(f.seenAt, now) : 'None sent'}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </>
  );
}

const Deliveries = ({ deliveries, now }: { deliveries: LiveData['deliveries']; now: number }) => (
  <Section title="On delivery now">
    <Table
      cols={['Order', 'Rider', 'Route', 'Stage', 'Position', 'Arrives in']}
      count={deliveries.length}
      empty="No riders are on delivery right now."
    >
      {deliveries.map((d) => {
        const t = d.tracking;
        return (
          <tr key={d.jobId + t.orderId}>
            <td className="font-bold">
              <Link className="link" href={`/orders/${t.orderId}`}>
                #{d.order}
              </Link>
            </td>
            <td>{d.rider}</td>
            <td>{d.route}</td>
            <td className="space-x-1 whitespace-nowrap">
              <Chip>{STAGE[t.stage]}</Chip>
              {riderState(d, now) === 'delayed' && <Chip tone="red">Late {ago(d.dueAt, now)}</Chip>}
            </td>
            <td className="whitespace-nowrap">
              {t.at && freshness(t.at, now) !== 'gone' ? past(t.at, now) : 'No recent position'}
            </td>
            <td className="whitespace-nowrap">
              {t.stage === 'arrived' ? 'Arrived' : t.etaMinutes === null ? '–' : `About ${t.etaMinutes} min`}
            </td>
          </tr>
        );
      })}
    </Table>
  </Section>
);

function Map({
  height,
  markers,
  routes,
  chosen,
  onPick,
  layers,
  mapsKey,
  streets,
  onStreets,
}: {
  height: number;
  markers: Marker[];
  routes: Tracking[];
  chosen: Pick | null;
  onPick: (pick: Pick) => void;
  layers: ReactNode;
  mapsKey?: string;
  streets: Streets;
  onStreets: (streets: Streets) => void;
}) {
  const zones = useZones();
  // Drawn at the width it is shown at, so that markers and names stay as large on a phone.
  const [W, setW] = useState(1000);
  const H = Math.min(height, Math.round(W * 1.1));
  const everything = (w = W): View =>
    fit(
      [...zones, ...markers].map((p) => [p.lng, p.lat] as const),
      w,
      Math.min(height, w * 1.1),
    );
  // Kept as it is while things move, so the map doesn't jump under the pointer.
  const [view, setView] = useState(everything);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; far: boolean } | null>(null);
  const dragged = useRef(false);
  const refit = useEffectEvent((w: number) => {
    setW(w);
    setView(everything(w));
  });
  useEffect(() => {
    let last = 0;
    const watch = new ResizeObserver(([entry]) => {
      const w = Math.round(entry!.contentRect.width);
      if (w > 0 && w !== last) refit((last = w));
    });
    watch.observe(svg.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const el = svg.current!;
    // A pinch on a trackpad comes as a wheel with Ctrl. A plain wheel still scrolls the page.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setView((v) => zoom(v, Math.exp(-e.deltaY / 200)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const x = (lng: number) => W / 2 + (lng - view.lng) * view.scale;
  const y = (lat: number) => H / 2 - (northing(lat) - northing(view.lat)) * view.scale;
  const inside = (px: number, py: number) => px > -20 && px < W + 20 && py > -20 && py < H + 20;
  const onGoogle = streets === 'on';
  // A name that would cover another is left out until there is room.
  const names: { estate: string; px: number; py: number }[] = [];
  for (const { estate, lng, lat } of zones) {
    const [px, py] = [x(lng), y(lat)];
    if (inside(px, py) && !names.some((n) => Math.abs(n.py - py) < 16 && Math.abs(n.px - px) < 90))
      names.push({ estate, px, py });
  }
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
    if (!d.far && Math.hypot(dx, dy) < 5) return;
    if (!d.far) svg.current!.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, far: true };
    dragged.current = true;
    setView((v) => pan(v, dx, dy));
  };
  const keys = (e: KeyboardEvent) => {
    const step: Record<string, (v: View) => View> = {
      ArrowLeft: (v) => pan(v, 60, 0),
      ArrowRight: (v) => pan(v, -60, 0),
      ArrowUp: (v) => pan(v, 0, 60),
      ArrowDown: (v) => pan(v, 0, -60),
      '+': (v) => zoom(v, 1.4),
      '=': (v) => zoom(v, 1.4),
      '-': (v) => zoom(v, 1 / 1.4),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    setView(step[e.key]!);
  };
  return (
    <>
      <div className="relative overflow-hidden rounded-xl">
        {mapsKey && (streets === 'loading' || onGoogle) && (
          <GoogleStreets apiKey={mapsKey} view={view} size={`${W} ${H}`} onState={onStreets} />
        )}
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          className="relative w-full cursor-grab touch-pan-y rounded-xl select-none active:cursor-grabbing"
          // Google's name and terms are along the bottom, and have to stay visible and open when clicked.
          style={onGoogle ? { clipPath: 'inset(0 0 24px 0)' } : undefined}
          role="group"
          tabIndex={0}
          aria-label="Map. Arrow keys move it, plus and minus zoom, and Tab goes through the markers."
          onKeyDown={keys}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, far: false };
            dragged.current = false;
          }}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onPointerLeave={() => drag.current?.far || (drag.current = null)}
          onDoubleClick={() => setView((v) => zoom(v, 1.6))}
        >
          <rect width={W} height={H} fill={onGoogle ? 'transparent' : '#ede7d9'} />
          {!onGoogle && here().code === 'KE' && (
            <polygon
              fill="#bfddec"
              points={[
                ...COAST.map(([lng, lat]) => `${x(lng).toFixed(1)},${y(lat).toFixed(1)}`),
                `${W * 400},${H * 600}`,
                `${W * 400},${-H * 600}`,
              ].join(' ')}
            />
          )}
          {(onGoogle ? [] : names).map((n) => (
            <text
              key={n.estate}
              x={n.px}
              y={n.py - 16}
              textAnchor="middle"
              fontSize="13"
              fontWeight="600"
              fill="#4b5563"
              stroke="#ede7d9"
              strokeWidth="3"
              paintOrder="stroke"
            >
              {n.estate}
            </text>
          ))}
          {routes.map((t) => (
            <line
              key={t.orderId}
              x1={x(t.pickup.lng)}
              y1={y(t.pickup.lat)}
              x2={x(t.drop.lng)}
              y2={y(t.drop.lat)}
              stroke="#4b5563"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="1 8"
            />
          ))}
          {markers.map((m) => {
            const [px, py] = [x(m.lng), y(m.lat)];
            if (!inside(px, py)) return null;
            const on = chosen?.id === m.pick.id && chosen.kind === m.pick.kind;
            const choose = () => dragged.current || onPick(m.pick);
            return (
              <g
                key={m.key}
                transform={`translate(${px.toFixed(1)} ${py.toFixed(1)})`}
                role="button"
                tabIndex={0}
                aria-label={m.label}
                aria-pressed={on}
                className="cursor-pointer"
                onClick={choose}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  dragged.current = false;
                  choose();
                }}
              >
                <title>{m.label}</title>
                {on && <circle r="20" fill="#ffc928" opacity=".55" />}
                <circle r="17" fill="transparent" />
                <g opacity={m.old ? 0.45 : 1}>{MARK[m.kind]}</g>
                {m.name && (
                  <text
                    y="26"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fill="#202124"
                    stroke="#fff"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {m.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        <div className="absolute top-2 right-2 flex flex-col overflow-hidden rounded-lg border border-line bg-white">
          {(
            [
              ['Zoom in', Plus, () => setView((v) => zoom(v, 1.5))],
              ['Zoom out', Minus, () => setView((v) => zoom(v, 1 / 1.5))],
              [
                'Show everything',
                Maximize,
                () => {
                  const all = everything();
                  if (JSON.stringify(all) === JSON.stringify(view))
                    toast('Everything is already on the map.');
                  setView(all);
                },
              ],
            ] as const
          ).map(([label, Icon, go]) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              onClick={go}
              className="p-2 hover:bg-chip"
            >
              <Icon size={17} />
            </button>
          ))}
        </div>
      </div>
      {layers}
    </>
  );
}

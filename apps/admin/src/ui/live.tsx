'use client';

import { COAST, here } from '@kiosk/shared-types';
import { tracking as trackingSchema, type adminLive, type Tracking } from '@kiosk/validation';
import type { z } from 'zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { liveTicket } from '@/lib/actions';
import { ago, words } from '@/lib/format';
import { Chip, Section, Table } from './parts';
import { useZones } from './country';

const W = 1000;
const H = 420;
const STAGE: Record<Tracking['stage'], string> = {
  none: 'Waiting',
  to_pickup: 'Going to pickup',
  collecting: 'At the shop',
  on_the_way: 'On the way',
  arrived: 'At the drop',
  delivered: 'Delivered',
};

/** Riders on delivery now, moved by the server's messages. Nothing on the map is estimated in the browser. */
export function Live({ deliveries, free, waiting }: z.output<typeof adminLive>) {
  const router = useRouter();
  const [moved, setMoved] = useState<Record<string, Tracking>>({});
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    let over = false;
    let close = () => {};
    let again: ReturnType<typeof setTimeout>;
    // A ticket opens one connection, so each reconnection asks for a new one.
    const open = async () => {
      const pass = await liveTicket();
      if (over) return;
      if (!pass) return void (again = setTimeout(() => void open(), 15_000));
      const socket = io(pass.url, {
        path: '/live',
        auth: { token: pass.ticket, kind: 'admin' },
        transports: ['websocket', 'polling'],
        reconnection: false,
      });
      close = () => socket.close();
      const retry = () => {
        setJoined(false);
        socket.close();
        if (!over) again = setTimeout(() => void open(), 5_000);
      };
      socket.on('connect', () =>
        socket.emit('admin:follow', (ack: { ok?: boolean }) => setJoined(Boolean(ack?.ok))),
      );
      socket.on('admin:tracking', (data: unknown) => {
        const next = trackingSchema.safeParse(data);
        if (next.success) setMoved((m) => ({ ...m, [next.data.orderId]: next.data }));
      });
      socket.on('disconnect', retry);
      socket.on('connect_error', retry);
    };
    void open();
    // New jobs and finished ones come with the page's own data.
    const refresh = setInterval(() => router.refresh(), 30_000);
    return () => {
      over = true;
      clearTimeout(again);
      clearInterval(refresh);
      close();
    };
  }, [router]);

  const zones = useZones();
  const now = deliveries.map((d) => ({ ...d, tracking: moved[d.tracking.orderId] ?? d.tracking }));
  const points = [
    ...zones.map((z) => [z.lng, z.lat] as const),
    ...free.map((f) => [f.lng, f.lat] as const),
    ...waiting.flatMap((w) => (w.lng === null || w.lat === null ? [] : [[w.lng, w.lat] as const])),
    ...now.flatMap(({ tracking: t }) =>
      [t.pickup, t.drop, ...(t.rider ? [t.rider] : [])].map((p) => [p.lng, p.lat] as const),
    ),
  ];
  const [lngs, lats] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const mid = [
    (Math.min(...lngs) + Math.max(...lngs)) / 2,
    (Math.min(...lats) + Math.max(...lats)) / 2,
  ] as const;
  const scale = Math.min(
    (W * 0.86) / (Math.max(...lngs) - Math.min(...lngs)),
    (H * 0.8) / (Math.max(...lats) - Math.min(...lats)),
  );
  const x = (lng: number) => W / 2 + (lng - mid[0]) * scale;
  const y = (lat: number) => H / 2 - (lat - mid[1]) * scale;
  const at = (p: { lng: number; lat: number }) => `${x(p.lng).toFixed(1)},${y(p.lat).toFixed(1)}`;
  const simulated = now.some((d) => d.tracking.simulated);
  return (
    <>
      <div className="card mb-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2>Live deliveries</h2>
            <p className="text-[13px] text-muted">
              Updated as riders move. Looking at this page is recorded.
            </p>
          </div>
          <Chip tone={joined ? 'green' : 'grey'}>
            {joined ? (simulated ? 'Live · simulated' : 'Live') : 'Connecting…'}
          </Chip>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full rounded-xl"
          role="img"
          aria-label={`Map with ${now.length} on delivery, ${free.length} free riders and ${waiting.length} orders waiting. The tables below list each one.`}
        >
          <rect width={W} height={H} fill="#ede7d9" />
          {here().code === 'KE' && (
            <polygon
              fill="#bfddec"
              points={[
                ...COAST.map(([lng, lat]) => at({ lng, lat })),
                `${W * 4},${H * 6}`,
                `${W * 4},${-H * 6}`,
              ].join(' ')}
            />
          )}
          {zones.map(({ estate: name, lng, lat }) => (
            <text
              key={name}
              x={x(lng)}
              y={y(lat) + 4}
              textAnchor="middle"
              fontSize="14"
              fontWeight="600"
              fill="#4b5563"
            >
              {name}
            </text>
          ))}
          {waiting.map(
            (w) =>
              w.lng !== null &&
              w.lat !== null && (
                <rect
                  key={w.orderId}
                  x={x(w.lng) - 7}
                  y={y(w.lat) - 7}
                  width="14"
                  height="14"
                  fill="#c62828"
                  stroke="#fff"
                  strokeWidth="3"
                >
                  <title>{`#${w.order}: waiting for a rider`}</title>
                </rect>
              ),
          )}
          {free.map((f) => (
            <circle
              key={f.riderId}
              cx={x(f.lng)}
              cy={y(f.lat)}
              r="8"
              fill="#fff"
              stroke="#168a45"
              strokeWidth="4"
            >
              <title>{`${f.rider}: free`}</title>
            </circle>
          ))}
          {now.map(({ jobId, order, tracking: t }) => (
            <g key={jobId + t.orderId}>
              <line
                x1={x(t.pickup.lng)}
                y1={y(t.pickup.lat)}
                x2={x(t.drop.lng)}
                y2={y(t.drop.lat)}
                stroke="#8fcba8"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="2 9"
              />
              <circle
                cx={x(t.pickup.lng)}
                cy={y(t.pickup.lat)}
                r="9"
                fill="#202124"
                stroke="#ffc928"
                strokeWidth="4"
              />
              <circle
                cx={x(t.drop.lng)}
                cy={y(t.drop.lat)}
                r="9"
                fill="#ff9f1c"
                stroke="#fff"
                strokeWidth="4"
              />
              {t.rider && (
                <g
                  style={{
                    transform: `translate(${x(t.rider.lng)}px, ${y(t.rider.lat)}px)`,
                    transition: 'transform 4.5s linear',
                  }}
                >
                  <title>{`#${order}: ${STAGE[t.stage]}`}</title>
                  <circle r="19" fill="#168a45" opacity=".22" />
                  <circle r="11" fill="#168a45" stroke="#fff" strokeWidth="3" />
                </g>
              )}
            </g>
          ))}
        </svg>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          <span>
            <i className="mr-1.5 inline-block size-2.5 rounded-full bg-green" />
            Rider on delivery
          </span>
          <span>
            <i className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-green bg-white" />
            Free rider
          </span>
          <span>
            <i className="mr-1.5 inline-block size-2.5 bg-red" />
            Order waiting for a rider
          </span>
          <span>
            <i className="mr-1.5 inline-block size-2.5 rounded-full border-2 border-yellow bg-ink" />
            Shop
          </span>
          <span>
            <i className="mr-1.5 inline-block size-2.5 rounded-full bg-orange" />
            Customer
          </span>
        </p>
      </div>
      <div className="card mb-7 overflow-x-auto p-0">
        <table className="table">
          <thead>
            <tr>
              {['Order', 'Rider', 'Route', 'Stage', 'Progress', 'ETA'].map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {now.map(({ jobId, order, rider, route, tracking: t }) => (
              <tr key={jobId + t.orderId}>
                <td className="font-bold">
                  <Link className="link" href={`/orders/${t.orderId}`}>
                    #{order}
                  </Link>
                </td>
                <td>{rider}</td>
                <td>{route}</td>
                <td>
                  <Chip>{STAGE[t.stage]}</Chip>
                </td>
                <td>
                  <progress
                    value={t.progress}
                    max={1}
                    aria-label={`Order ${order} progress`}
                    className="h-1.5 w-28 overflow-hidden rounded-full [&::-moz-progress-bar]:bg-green [&::-webkit-progress-bar]:bg-chip [&::-webkit-progress-value]:bg-green"
                  />
                </td>
                <td>
                  {t.etaMinutes === null ? '–' : t.stage === 'arrived' ? 'Arrived' : `${t.etaMinutes} min`}
                </td>
              </tr>
            ))}
            {!now.length && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted">
                  No riders are on delivery right now.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="Orders waiting for a rider">
          <Table
            cols={['Order', 'From', 'To', 'Waiting']}
            count={waiting.length}
            empty="None. Every trip has a rider."
          >
            {waiting.map((w) => (
              <tr key={w.orderId}>
                <td className="font-bold">
                  <Link className="link" href={`/orders/${w.orderId}`}>
                    #{w.order}
                  </Link>
                </td>
                <td>{w.business}</td>
                <td>{w.to}</td>
                <td className="whitespace-nowrap">{ago(w.since)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Free riders">
          <Table
            cols={['Rider', 'Vehicle', 'Last seen']}
            count={free.length}
            empty="No free riders right now."
          >
            {free.map((f) => (
              <tr key={f.riderId}>
                <td className="font-semibold">
                  <Link className="link" href={`/riders/${f.riderId}`}>
                    {f.rider}
                  </Link>
                </td>
                <td>{words(f.vehicle)}</td>
                <td className="whitespace-nowrap">{ago(f.seenAt)} ago</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

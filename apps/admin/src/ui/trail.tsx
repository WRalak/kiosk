import type { trailResponse } from '@kiosk/validation';
import type { z } from 'zod';
import { when } from '@/lib/format';

type Point = { lng: number; lat: number };
const [W, H, EDGE] = [460, 300, 26];

/** Where a rider's phone was during one delivery, drawn to scale. No map company is told about it. */
export function Trail({ of: t }: { of: z.output<typeof trailResponse> }) {
  const all: Point[] = [t.shop, t.door, ...t.points];
  // A degree of longitude is shorter the further it is from the equator.
  const squeeze = Math.cos((t.shop.lat * Math.PI) / 180);
  const xs = all.map((p) => p.lng * squeeze);
  const ys = all.map((p) => p.lat);
  const [left, top] = [Math.min(...xs), Math.max(...ys)];
  const [wide, high] = [Math.max(...xs) - left, top - Math.min(...ys)];
  const scale = Math.min((W - 2 * EDGE) / Math.max(wide, 1e-4), (H - 2 * EDGE) / Math.max(high, 1e-4));
  const at = (p: Point) =>
    [
      EDGE + (W - 2 * EDGE - wide * scale) / 2 + (p.lng * squeeze - left) * scale,
      EDGE + (H - 2 * EDGE - high * scale) / 2 + (top - p.lat) * scale,
    ] as const;
  const mark = (p: Point, name: string, fill: string) => {
    const [x, y] = at(p);
    return (
      <g>
        <circle cx={x} cy={y} r={7} fill={fill} stroke="#fff" strokeWidth={2} />
        <text
          x={x > W / 2 ? x - 11 : x + 11}
          y={y + 4}
          textAnchor={x > W / 2 ? 'end' : 'start'}
          className="fill-ink text-[13px] font-bold"
          stroke="#fff"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {name}
        </text>
      </g>
    );
  };
  const [first, last] = [t.points[0], t.points.at(-1)];
  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-xl border border-line bg-white"
        role="img"
        aria-label={`The rider’s way from the shop to the address, ${t.points.length} positions`}
      >
        <polyline
          points={t.points.map((p) => at(p).join(',')).join(' ')}
          fill="none"
          stroke="#263b80"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {t.points.map((p, i) => {
          const [x, y] = at(p);
          return (
            <circle key={i} cx={x} cy={y} r={3} fill="#263b80">
              <title>{when(p.at)}</title>
            </circle>
          );
        })}
        {mark(t.shop, 'Shop', '#ffc928')}
        {mark(t.door, 'Address', '#168a45')}
        {last && mark(last, 'Last seen', '#263b80')}
      </svg>
      <figcaption className="mt-3 text-[13px] text-muted">
        {first && last
          ? t.points.length === 1
            ? `One position, at ${when(first.at)}.`
            : `${t.points.length} positions, from ${when(first.at)} to ${when(last.at)}. The phone was quiet for up to ${t.gap} minutes.`
          : 'No positions were kept.'}{' '}
        A phone’s position can be wrong by a street, and by more between tall buildings.
      </figcaption>
    </figure>
  );
}

'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ksh, whole } from '@/lib/format';

/** Checked against each other for colour blindness. The second is also dashed, so colour is never all there is. */
const LOOK = [
  { stroke: '#2f4bab', dash: undefined },
  { stroke: '#c2620a', dash: '6 4' },
];
const INK = '#4b5563';

/** One or two lines on one scale, with a key and the same figures in a table. */
export function Compare({
  data,
  names,
  label,
  money = false,
}: {
  data: { label: string; values: (number | null)[] }[];
  /** One for each value. */
  names: string[];
  label: string;
  money?: boolean;
}) {
  const show = (n: number | null | undefined) =>
    n === null || n === undefined ? '–' : money ? ksh(n) : whole(n);
  return (
    <figure aria-label={label}>
      {names.length > 1 && (
        <figcaption className="mb-2 flex gap-5 text-xs">
          {names.map((n, i) => (
            <span key={n} className="flex items-center gap-2">
              <svg width="22" height="6" aria-hidden>
                <line
                  x1="1"
                  x2="21"
                  y1="3"
                  y2="3"
                  stroke={LOOK[i]!.stroke}
                  strokeWidth="2"
                  strokeDasharray={LOOK[i]!.dash}
                />
              </svg>
              {n}
            </span>
          ))}
        </figcaption>
      )}
      <div aria-hidden className="h-52 overflow-hidden">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 208 }}>
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#e3e6ec" />
            <XAxis
              dataKey="label"
              interval="equidistantPreserveStart"
              tickLine={false}
              axisLine={{ stroke: INK }}
              tick={{ fill: INK, fontSize: 12 }}
            />
            <YAxis
              width={money ? 60 : 34}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fill: INK, fontSize: 12 }}
              tickFormatter={(n: number) =>
                Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n)
              }
            />
            <Tooltip
              cursor={{ stroke: INK, strokeWidth: 1 }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
                return active && d ? (
                  <div className="rounded-lg bg-ink px-3 py-2 text-xs text-white">
                    <strong className="block">{d.label}</strong>
                    {names.map((n, i) => (
                      <span key={n} className="block">
                        {n}: {show(d.values[i])}
                      </span>
                    ))}
                  </div>
                ) : null;
              }}
            />
            {names.map((n, i) => (
              <Line
                key={n}
                name={n}
                dataKey={(d: (typeof data)[number]) => d.values[i]}
                stroke={LOOK[i]!.stroke}
                strokeWidth={2}
                {...(LOOK[i]!.dash && { strokeDasharray: LOOK[i]!.dash })}
                dot={false}
                activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-1">
        <summary className="link text-xs">See the figures</summary>
        <table className="table mt-2">
          <thead>
            <tr>
              <th scope="col">{label}</th>
              {names.map((n) => (
                <th key={n} scope="col" className="num">
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <td>{d.label}</td>
                {names.map((n, i) => (
                  <td key={n} className="num">
                    {show(d.values[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

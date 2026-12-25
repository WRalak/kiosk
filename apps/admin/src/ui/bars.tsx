'use client';

import {
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ksh, whole } from '@/lib/format';

/** One series of bars, the highest one darker. The same figures are in a table for screen readers. */
export function Bars({
  data,
  name,
  money = false,
}: {
  data: { label: string; value: number }[];
  name: string;
  money?: boolean;
}) {
  const top = Math.max(...data.map((d) => d.value));
  const show = money ? ksh : whole;
  return (
    <figure aria-label={name}>
      <div aria-hidden className="h-56 overflow-hidden">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 224 }}>
          <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#e3e6ec" />
            <XAxis
              dataKey="label"
              interval="equidistantPreserveStart"
              tickLine={false}
              axisLine={{ stroke: '#4b5563' }}
              tick={{ fill: '#4b5563', fontSize: 12 }}
            />
            <YAxis
              width={money ? 60 : 34}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#4b5563', fontSize: 12 }}
              tickFormatter={(n: number) =>
                Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n)
              }
            />
            <Tooltip
              cursor={{ fill: '#eef0f3' }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as { label: string; value: number } | undefined;
                return active && d ? (
                  <div className="rounded-lg bg-ink px-3 py-2 text-xs text-white">
                    <strong className="block text-sm">{show(d.value)}</strong>
                    {d.label} · {name}
                  </div>
                ) : null;
              }}
            />
            <ReferenceLine y={0} stroke="#4b5563" />
            <Bar dataKey="value" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.label} fill={d.value === top && top > 0 ? '#1d4ed8' : '#93b1f0'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{name}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>{show(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

'use client';

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ksh } from '@/lib/format';

/** One line of money over a few days. The same figures are in a table for screen readers. */
export const Trend = ({ data, name }: { data: { label: string; value: number }[]; name: string }) => (
  <figure aria-label={name} className="mt-2">
    <figcaption className="text-xs text-muted">{name}</figcaption>
    <div aria-hidden className="h-28 overflow-hidden">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 280, height: 112 }}>
        <AreaChart data={data} margin={{ top: 8, right: 14, left: 14, bottom: 0 }}>
          <XAxis
            dataKey="label"
            interval="preserveStartEnd"
            tickLine={false}
            axisLine={{ stroke: '#e3e6ec' }}
            tick={{ fill: '#4b5563', fontSize: 11 }}
          />
          <YAxis hide domain={[0, (top: number) => Math.max(top, 1)]} />
          <Tooltip
            isAnimationActive={false}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as { label: string; value: number } | undefined;
              return active && d ? (
                <div className="rounded-lg bg-ink px-3 py-2 text-xs text-white">
                  <strong className="block text-sm">{ksh(d.value)}</strong>
                  {d.label}
                </div>
              ) : null;
            }}
          />
          <Area
            dataKey="value"
            type="linear"
            stroke="#263b80"
            strokeWidth={2}
            fill="#263b80"
            fillOpacity={0.12}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    <table className="sr-only">
      <caption>{name}</caption>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row">{d.label}</th>
            <td>{ksh(d.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </figure>
);

import Link from 'next/link';
import { choices, type Chosen } from '@/lib/filters';
import { whoAmI } from '@/lib/api';
import { isoDay, search } from '@/lib/format';
import { Lookup } from './act';

/** A plain form, so the filters live in the address and can be shared or bookmarked. */
export async function FilterForm({ path, chosen }: { path: string; chosen: Chosen }) {
  const picks = choices((await whoAmI()).zones.map((z) => z.estate));
  const today = new Date();
  const back = (days: number) => isoDay(new Date(today.getTime() - days * 86_400_000));
  const presets: [string, string, string][] = [
    ['Today', back(0), back(0)],
    ['7 days', back(6), back(0)],
    ['30 days', back(29), back(0)],
    ['90 days', back(89), back(0)],
    ['This year', `${isoDay(today).slice(0, 4)}-01-01`, back(0)],
  ];
  const f = chosen.filters;
  const more = picks.some(([k]) => f[k]) || f.businessId || f.riderId || f.customerId;
  return (
    <form action={path} key={chosen.query} className="card mb-5 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="from">
            From
          </label>
          <input id="from" name="from" type="date" className="field w-40" defaultValue={chosen.from} />
        </div>
        <div>
          <label className="label" htmlFor="to">
            To
          </label>
          <input id="to" name="to" type="date" className="field w-40" defaultValue={chosen.to} />
        </div>
        <button className="btn btn-navy">Show</button>
        <div className="flex flex-wrap gap-1.5">
          {presets.map(([label, from, to]) => (
            <Link
              key={label}
              href={path + search({ from, to })}
              aria-current={from === chosen.from && to === chosen.to ? 'true' : undefined}
              className="btn btn-small aria-[current]:border-navy aria-[current]:bg-navy-tint"
            >
              {label}
            </Link>
          ))}
        </div>
      </div>
      <details className="mt-3" open={Boolean(more)}>
        <summary className="link">More filters</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {picks.map(([name, label, options]) => (
            <div key={name}>
              <label className="label" htmlFor={name}>
                {label}
              </label>
              <select id={name} name={name} className="field" defaultValue={f[name] ?? ''}>
                <option value="">All</option>
                {options.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          ))}
          {(['business', 'rider', 'customer'] as const).map((kind) => (
            <div key={kind}>
              <label className="label capitalize" htmlFor={kind}>
                {kind}
              </label>
              <Lookup id={kind} kind={kind} name={`${kind}Id`} start={f[`${kind}Id`] ?? ''} />
            </div>
          ))}
          <div className="flex items-end">
            <Link className="btn w-full" href={path}>
              Clear all
            </Link>
          </div>
        </div>
      </details>
      {chosen.invalid && (
        <p role="alert" className="mt-3 font-semibold text-red-dark">
          Those filters can’t be used together. Check that the dates are in order.
        </p>
      )}
    </form>
  );
}

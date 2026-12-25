import type { ReactNode } from 'react';
import { Download, Search } from 'lucide-react';
import Link from 'next/link';
import { Busy } from './busy';
import { initials, search, whole, type Tone } from '@/lib/format';

const TONE: Record<Tone, string> = {
  green: 'bg-green-tint text-green-dark',
  yellow: 'bg-yellow text-ink',
  orange: 'bg-orange-tint text-orange-text',
  red: 'bg-red-tint text-red-dark',
  navy: 'bg-navy-tint text-navy-mid',
  grey: 'bg-chip text-ink',
};
export const Chip = ({ tone = 'grey', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ${TONE[tone]}`}>
    {children}
  </span>
);

export const Head = ({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) => (
  <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1>{title}</h1>
      {note && <p className="mt-1 text-muted">{note}</p>}
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </header>
);
export const Stat = ({
  label,
  value,
  note,
  tone = 'grey',
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: Tone;
}) => (
  <div className="card p-4">
    <p className="text-[13px] text-muted">{label}</p>
    <p className="mt-1 mb-2 font-head text-xl font-extrabold tabular-nums">{value}</p>
    {note && <Chip tone={tone}>{note}</Chip>}
  </div>
);
export const Stats = ({ children }: { children: ReactNode }) => (
  <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
);
export const Section = ({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section className="mb-7">
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2>{title}</h2>
        {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

/** Columns that hold numbers start with `#`, so they line up on the right. A column can also be its name and what to show. */
export function Table({
  cols,
  empty,
  count,
  children,
}: {
  cols: (string | [string, ReactNode])[];
  empty: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Table">
      <table className="table">
        <thead>
          <tr>
            {cols.map((col) => {
              const [name, shown] = typeof col === 'string' ? [col, col.replace(/^#/, '')] : col;
              return (
                <th key={name} scope="col" className={name.startsWith('#') ? 'num' : undefined}>
                  {shown}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {count ? (
            children
          ) : (
            <tr>
              <td colSpan={cols.length} className="py-10 text-center text-muted">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export const Who = ({ name, note, href }: { name: string; note?: ReactNode; href?: string }) => (
  <div className="flex items-center gap-2.5">
    <span
      aria-hidden
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy-tint text-[11px] font-bold text-navy-mid"
    >
      {initials(name)}
    </span>
    <div className="min-w-0">
      {href ? (
        <Link href={href} className="font-semibold hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-semibold">{name}</span>
      )}
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  </div>
);

type Query = { q: string; view: string; page: number };
export function Filters({
  path,
  query,
  views,
  placeholder = 'Search',
  searchable = true,
}: {
  path: string;
  query: Query;
  views: [string, string][];
  placeholder?: string;
  searchable?: boolean;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {searchable && (
        <form action={path} className="relative w-full sm:w-72" role="search">
          <Search aria-hidden size={16} className="absolute top-3.5 left-3.5 text-muted" />
          <input
            name="q"
            defaultValue={query.q}
            key={query.q}
            placeholder={placeholder}
            aria-label={placeholder}
            className="field pl-10"
            maxLength={80}
          />
          {query.view !== 'all' && <input type="hidden" name="view" value={query.view} />}
        </form>
      )}
      {views.map(([key, label]) => (
        <Link
          key={key}
          href={path + search({ view: key === 'all' ? '' : key, q: query.q })}
          aria-current={query.view === key ? 'true' : undefined}
          className={`rounded-full border px-3.5 py-2 text-[13px] font-semibold ${
            query.view === key ? 'border-navy bg-navy text-white' : 'border-line bg-white'
          }`}
        >
          {label}
          <Busy />
        </Link>
      ))}
    </div>
  );
}
export function Pager({
  path,
  query,
  total,
  pageSize,
}: {
  path: string;
  query: Record<string, string | number> & { page: number };
  total: number;
  pageSize: number;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1)
    return total > 0 ? <p className="mt-3 text-[13px] text-muted">{whole(total)} in total</p> : null;
  const to = (page: number) =>
    path + search({ ...query, view: query.view === 'all' ? '' : query.view, page });
  return (
    <nav aria-label="Pages" className="mt-3 flex items-center justify-between gap-3">
      <p className="text-[13px] text-muted">
        Page {query.page} of {last} · {whole(total)} in total
      </p>
      <div className="flex gap-2">
        {query.page > 1 && (
          <Link className="btn btn-small" href={to(query.page - 1)}>
            Previous
            <Busy />
          </Link>
        )}
        {query.page < last && (
          <Link className="btn btn-small" href={to(query.page + 1)}>
            Next
            <Busy />
          </Link>
        )}
      </div>
    </nav>
  );
}
/** A plain link, so the browser saves the file the server sends. */
export const Export = ({
  report,
  label = 'Export CSV',
  query = '',
  format = 'csv',
}: {
  report: string;
  label?: string;
  query?: string;
  format?: 'csv' | 'xlsx';
}) => (
  <a className="btn btn-small" href={`/export/${report}?format=${format}${query && `&${query}`}`} download>
    <Download size={15} aria-hidden />
    {label}
  </a>
);
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="divide-y divide-line">
    {rows.map(([k, v]) => (
      <div key={k} className="flex justify-between gap-4 py-2.5">
        <dt className="text-muted">{k}</dt>
        <dd className="text-right font-medium tabular-nums">{v}</dd>
      </div>
    ))}
  </dl>
);

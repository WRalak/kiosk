'use client';

import { Download } from 'lucide-react';
import { usePower } from './country';

/** A plain link, so the browser saves the file the server sends. Only for those who may download. */
export function Export({
  report,
  format = 'csv',
  label = 'Export CSV',
  query = '',
}: {
  report: string;
  format?: 'csv' | 'xlsx';
  label?: string;
  query?: string;
}) {
  if (!usePower('exports')) return null;
  return (
    <a className="btn btn-small" href={`/export/${report}?format=${format}${query && `&${query}`}`} download>
      <Download size={15} aria-hidden />
      {label}
    </a>
  );
}

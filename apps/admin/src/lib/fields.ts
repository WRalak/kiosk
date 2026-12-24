import { fromLocal } from '@kiosk/utilities';

/** Fields of a dialog, described as data so server pages can hand them to the browser. */
export interface FieldSpec {
  name: string;
  label: string;
  type?:
    | 'text'
    | 'textarea'
    | 'number'
    | 'select'
    | 'date'
    | 'datetime'
    | 'checkbox'
    | 'password'
    | 'estates'
    | 'many'
    | 'lookup';
  note?: string;
  options?: [string, string][];
  /** For `lookup`: whose names to search. */
  kind?: 'business' | 'rider' | 'customer';
  value?: string | number | boolean | string[];
  /** Left out of the request when empty. `null` sends null instead. */
  empty?: 'omit' | 'null';
  max?: number;
  /** Shown only while another field has one of these values. */
  when?: { name: string; is: string[] };
}
export type Values = Record<string, string | boolean | string[]>;
export const isShown = (f: FieldSpec, values: Values) =>
  !f.when || f.when.is.includes(String(values[f.when.name]));

/** Turns what was typed into the JSON the API expects. Times are the country’s own. */
export function toBody(
  fields: FieldSpec[],
  values: Values,
): { body: Record<string, unknown>; missing: string[] } {
  const body: Record<string, unknown> = {};
  const missing: string[] = [];
  for (const f of fields) {
    if (!isShown(f, values)) continue;
    const v = values[f.name];
    if (f.type === 'checkbox') body[f.name] = v === true;
    else if (f.type === 'estates' || f.type === 'many') body[f.name] = v ?? [];
    else {
      const text = String(v ?? '').trim();
      if (!text) {
        if (f.empty === 'null') body[f.name] = null;
        else if (!f.empty) missing.push(f.name);
      } else if (f.type === 'number') {
        const n = Number(text.replace(/,/g, ''));
        if (Number.isFinite(n)) body[f.name] = n;
        else missing.push(f.name);
      } else if (f.type === 'datetime')
        body[f.name] = fromLocal(text.slice(0, 10), text.slice(11, 16)).toISOString();
      else body[f.name] = f.type === 'password' ? String(v) : text;
    }
  }
  return { body, missing };
}

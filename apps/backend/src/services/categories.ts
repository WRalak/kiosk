import { inOrder, type CategoryInfo } from '@kiosk/validation';
import { ApiError } from '../http/errors';
import { CategoryRow } from '../models/marketplace';
import { configAt } from './config';
import { restrictedNow } from './restricted';

/** Every category there is, in the order staff made them. */
export const categoryRows = () => CategoryRow.find().sort({ sort: 1, label: 1 });
type Row = Awaited<ReturnType<typeof categoryRows>>[number];

export const toInfo = (c: Row): CategoryInfo => ({
  key: c.key,
  label: c.label,
  icon: c.icon,
  parent: c.parentKey ?? null,
  restricted: c.restricted,
});
/** The name of a category, or its key made readable if it has gone. */
export async function categoryNames(): Promise<(key: string) => string> {
  const names = new Map((await categoryRows()).map((c) => [c.key, c.label]));
  return (key) => names.get(key) ?? key.replaceAll('_', ' ');
}

/** What the apps show here: the main categories in this country's order, and everything with its name. */
export async function shownCategories(): Promise<{ categories: string[]; list: CategoryInfo[] }> {
  const [rows, catalog, rule] = await Promise.all([categoryRows(), configAt('catalog'), restrictedNow()]);
  const mains = rows.filter((c) => !c.parentKey);
  return {
    categories: inOrder(catalog.order, mains)
      .filter((c) => c.active && !catalog.hidden.includes(c.key) && (rule.live || !c.restricted))
      .map((c) => c.key),
    // Shops keep a category that was switched off, so its name still has to be known.
    list: inOrder(catalog.order, rows).map(toInfo),
  };
}

/** The category and what is under it, as chosen by a shop. Names come from the app, so none is trusted to exist. */
export async function checkCategories(category: string, subcategories: string[], had: string[] = []) {
  const rows = await categoryRows();
  const usable = (key: string) => rows.find((c) => c.key === key && (c.active || had.includes(key)));
  const main = usable(category);
  if (!main || main.parentKey)
    throw new ApiError(400, 'NO_CATEGORY', 'Choose the kind of shop from the list.');
  const under = [...new Set(subcategories)].map((key) => {
    const found = usable(key);
    if (found?.parentKey !== category)
      throw new ApiError(400, 'NO_CATEGORY', `Choose from what is under ${main.label}.`);
    return found;
  });
  return { restricted: under.length ? under.some((c) => c.restricted) : main.restricted };
}

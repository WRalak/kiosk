import { sql } from 'drizzle-orm';
import type { DocOf, Filter } from '../database/model';
import { rows } from '../database/model';
import * as t from '../models';
import { Contact } from '../models/care';

/** Joined as a customer and never placed an order. Owners and riders came for something else. */
export const NEVER_ORDERED: Filter<typeof t.accounts> = {
  deletion: { $exists: false },
  $sql: sql`not exists (select 1 from ${t.orders} where ${t.orders.customerId} = ${t.accounts.id})
    and not exists (select 1 from ${t.roleGrants} where ${t.roleGrants.accountId} = ${t.accounts.id} and ${t.roleGrants.role} <> 'customer')`,
};

/** The newest contact with each of these people. */
export async function lastContacts(accountIds: string[]): Promise<Map<string, DocOf<typeof Contact>>> {
  const c = t.contacts;
  const newest = await rows<{ id: string }>(
    sql`select distinct on (${c.accountId}) ${c.id} as id from ${c}
      where ${Contact.where({ accountId: { $in: accountIds } })} order by ${c.accountId}, ${c.at} desc, ${c.id} desc`,
  );
  const found = await Contact.find({ id: { $in: newest.map((n) => n.id) } });
  return new Map(found.map((f) => [f.accountId, f]));
}

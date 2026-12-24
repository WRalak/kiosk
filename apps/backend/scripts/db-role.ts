import '../src/app';
import { MODELS } from '../src/database/model';

/**
 * Prints the database permissions the API needs, and no more. The database already refuses changes to history; without
 * these rights the API's password can't switch that off, change a table or empty one. Nothing is connected to or changed.
 *
 *   npm run db:role -- kiosk
 */
const db = process.argv[2] ?? 'kiosk';
if (!/^\w+$/.test(db)) throw new Error('A database name has only letters, numbers and _.');
const history = (is: boolean) =>
  MODELS.filter((m) => Boolean(m.options.appendOnly) === is)
    .map((m) => m.name)
    .sort()
    .join(', ');
process.stdout.write(`-- Run as the owner of "${db}", after "npm run migrate".
do $$ begin
  if not exists (select from pg_roles where rolname = 'kiosk_api') then create role kiosk_api login; end if;
end $$;
revoke all on database ${db} from public;
grant connect on database ${db} to kiosk_api;
revoke create on schema public from public;
grant usage on schema public, drizzle to kiosk_api;
grant select on drizzle.__drizzle_migrations to kiosk_api;
grant select, insert, update, delete on ${history(false)} to kiosk_api;
grant select, insert on ${history(true)} to kiosk_api;
-- Tables that a later update adds work at once. Run this again to keep new history tables add-only too.
alter default privileges in schema public grant select, insert, update, delete on tables to kiosk_api;
-- Then choose its password. In psql: \\password kiosk_api
`);

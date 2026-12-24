-- Attacks the rules of target-schema.sql. Run on a scratch database that has it loaded:
--   psql -v ON_ERROR_STOP=1 -d kiosk_design -f target-schema.test.sql
-- It stops at the first rule that doesn't hold, and leaves nothing behind.
\set QUIET on
\pset tuples_only on
begin;

create function pg_temp.refused(what text, code text, attack text) returns void language plpgsql as $$
begin
  begin
    execute attack;
    set constraints all immediate;
  exception when others then
    if sqlstate = code then raise notice 'refused: %', what; set constraints all deferred; return; end if;
    raise exception '%: refused for the wrong reason (% %)', what, sqlstate, sqlerrm;
  end;
  raise exception 'ALLOWED: %', what;
end $$;
create function pg_temp.is(what text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '%: got %, wanted %', what, got, want; end if;
  raise notice 'right: %', what;
end $$;

-- The shape
select pg_temp.is('every table says what it is for, how rows go and how long they stay', string_agg(relname, ', '), null)
  from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname <> 'spatial_ref_sys'
  and coalesce(array_length(string_to_array(obj_description(oid), '|'), 1), 0) <> 3;
select pg_temp.is('no floating-point column anywhere', string_agg(table_name || '.' || column_name, ', '), null)
  from information_schema.columns where table_schema = 'public' and data_type in ('real', 'double precision', 'money')
  and table_name not like '%spatial%' and table_name not like 'geo%';
select pg_temp.is('every table has a primary key', string_agg(relname, ', '), null)
  from pg_class c where relkind = 'r' and relnamespace = 'public'::regnamespace
  and not exists (select 1 from pg_constraint where conrelid = c.oid and contype = 'p');

-- A small world: two shops, one customer, one rider
insert into countries (code, name, currency, minor_units, time_zone, phone_prefix, phone_pattern) values
  ('KE', 'Kenya', 'KES', 1, 'Africa/Nairobi', '254', '^254[17]'), ('GH', 'Ghana', 'GHS', 100, 'Africa/Accra', '233', '^233');
insert into roles values ('customer', 'app', 'Customer'), ('business', 'app', 'Business'), ('rider', 'app', 'Rider');
insert into categories values ('food', 'Restaurants');
insert into regions values ('00000000-0000-0000-0000-0000000000a1', 'KE', 'Mombasa');
insert into cities values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'KE', 'Mombasa');
insert into neighbourhoods values ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a2', 'KE', 'Nyali', 'point(39.70 -4.03)');
insert into delivery_zones (neighbourhood_id, country, area, flat_fee) values
  ('00000000-0000-0000-0000-0000000000a3', 'KE', 'polygon((39.69 -4.04, 39.72 -4.04, 39.72 -4.02, 39.69 -4.02, 39.69 -4.04))', 60);
insert into users (id, country, phone) values
  ('00000000-0000-0000-0000-0000000000b1', 'KE', '254712345678'), ('00000000-0000-0000-0000-0000000000b2', 'KE', '254722000002');
insert into customers (user_id, country) values ('00000000-0000-0000-0000-0000000000b1', 'KE');
insert into riders (user_id, country, neighbourhood_id) values ('00000000-0000-0000-0000-0000000000b2', 'KE', '00000000-0000-0000-0000-0000000000a3');
insert into admin_users (id, email, name, password_hash, totp_secret_encrypted) values ('00000000-0000-0000-0000-0000000000c1', 'x@example.com', 'x', 'x', 'x');
insert into businesses (id, country, legal_name, tax_number, category) values ('00000000-0000-0000-0000-0000000000d1', 'KE', 'A', 'x', 'food');
insert into business_branches (id, business_id, country, neighbourhood_id, name, landmark, opens_at, closes_at, delivery_modes, status) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'KE', '00000000-0000-0000-0000-0000000000a3', 'One', 'x', '08:00', '20:00', '{pickup}', 'active'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'KE', '00000000-0000-0000-0000-0000000000a3', 'Two', 'x', '08:00', '20:00', '{pickup}', 'active');
insert into products (id, branch_id, name, section, price) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1', 'Pilau', 'x', 350),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000e2', 'Biryani', 'x', 450);
insert into inventory (product_id, on_hand) values ('00000000-0000-0000-0000-0000000000f1', 2), ('00000000-0000-0000-0000-0000000000f2', 2);
insert into orders (id, number, country, currency, customer_id, branch_id, client_key, payment_method, subtotal, total, commission_rate, commission, delivery_pin_hash)
  select ('00000000-0000-0000-0001-00000000000' || n)::uuid, 'K' || n, 'KE', 'KES', '00000000-0000-0000-0000-0000000000b1',
    ('00000000-0000-0000-0000-0000000000e' || n)::uuid, gen_random_uuid(), 'mpesa', 350, 350, 10, 35, repeat('x', 43)
  from generate_series(1, 2) n;
insert into financial_accounts (id, country, currency, code, kind) values
  ('00000000-0000-0000-0002-000000000001', 'KE', 'KES', 'mpesa', 'asset'),
  ('00000000-0000-0000-0002-000000000002', 'KE', 'KES', 'customer_funds', 'liability'),
  ('00000000-0000-0000-0002-000000000003', 'GH', 'GHS', 'bank', 'asset');

-- The ledger
insert into ledger_transactions (id, idempotency_key, kind, currency, actor, reference) values
  ('00000000-0000-0000-0003-000000000001', 'paid:1', 'customer_payment', 'KES', 'system', 'K1');
insert into ledger_entries (transaction_id, account_id, currency, side, amount) values
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000001', 'KES', 'D', 350),
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000002', 'KES', 'C', 350);
set constraints all immediate; set constraints all deferred;
select pg_temp.refused('the same money posted twice', '23505', $$insert into ledger_transactions (idempotency_key, kind, currency, actor, reference) values ('paid:1', 'x', 'KES', 'x', 'x')$$);
select pg_temp.refused('a transaction with no lines', '23514', $$insert into ledger_transactions (idempotency_key, kind, currency, actor, reference) values ('empty', 'x', 'KES', 'x', 'x')$$);
select pg_temp.refused('one side only, added later', '23514', $$insert into ledger_entries (transaction_id, account_id, currency, side, amount) values ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000001', 'KES', 'D', 1)$$);
select pg_temp.refused('two currencies in one transaction', '23503', $$insert into ledger_entries (transaction_id, account_id, currency, side, amount) values ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000003', 'KES', 'D', 1)$$);
select pg_temp.refused('changing a posted amount', '42501', $$update ledger_entries set amount = 1$$);
select pg_temp.refused('deleting a posted line', '42501', $$delete from ledger_entries$$);
select pg_temp.refused('negative money', '23514', $$update inventory set on_hand = on_hand; insert into platform_expenses (transaction_id, currency, category, description, amount, spent_on, recorded_by) values ('00000000-0000-0000-0003-000000000001', 'KES', 'x', 'x', -5, now(), '00000000-0000-0000-0000-0000000000c1')$$);

-- Orders and stock
select pg_temp.refused('a total that doesn''t add up', '23514', $$update orders set total = 1 where number = 'K1'$$);
select pg_temp.refused('skipping steps', '23514', $$update orders set status = 'delivered', delivered_at = now() where number = 'K1'$$);
select pg_temp.refused('selling more than there is', '23514', $$update inventory set on_hand = on_hand - 3 where product_id = '00000000-0000-0000-0000-0000000000f1'$$);
select pg_temp.refused('an order in another country''s money', '23503', $$update orders set currency = 'GHS' where number = 'K1'$$);
select pg_temp.refused('the same tap twice', '23505', $$insert into orders (number, country, currency, customer_id, branch_id, client_key, payment_method, subtotal, total, commission_rate, commission, delivery_pin_hash) select 'K9', country, currency, customer_id, branch_id, client_key, 'mpesa', 350, 350, 10, 35, repeat('x', 43) from orders where number = 'K1'$$);

-- Payments
insert into payments (id, country, currency, purpose, order_id, amount, provider, method, provider_reference) values
  ('00000000-0000-0000-0004-000000000001', 'KE', 'KES', 'order', '00000000-0000-0000-0001-000000000001', 350, 'mpesa', 'mpesa', 'ws_1');
select pg_temp.refused('a second prompt while one is waiting', '23505', $$insert into payments (country, currency, purpose, order_id, amount, provider, method, provider_reference) values ('KE', 'KES', 'order', '00000000-0000-0000-0001-000000000001', 350, 'mpesa', 'mpesa', 'ws_2')$$);
select pg_temp.refused('confirmed without being checked', '23514', $$update payments set status = 'confirmed'$$);
update payments set status = 'confirmed', verified_at = now(), provider_receipt = 'R1';
select pg_temp.refused('one receipt for two payments', '23505', $$insert into payments (country, currency, purpose, amount, provider, method, provider_reference, provider_receipt) values ('KE', 'KES', 'unmatched', 350, 'mpesa', 'mpesa', 'ws_3', 'R1')$$);
insert into payment_callbacks (provider, provider_reference, body_hash, body) values ('mpesa', 'ws_1', repeat('h', 43), '{}');
select pg_temp.refused('the same callback twice', '23505', $$insert into payment_callbacks (provider, provider_reference, body_hash, body) values ('mpesa', 'ws_1', repeat('h', 43), '{}')$$);
insert into business_payout_accounts (id, business_id, kind, destination, set_by) values ('00000000-0000-0000-0005-000000000001', '00000000-0000-0000-0000-0000000000d1', 'till', '1', '00000000-0000-0000-0000-0000000000c1');
insert into business_settlements (branch_id, currency, payout_account_id, period_to, net, prepared_by, provider) values ('00000000-0000-0000-0000-0000000000e1', 'KES', '00000000-0000-0000-0005-000000000001', now(), 5, 'system', 'mpesa');
select pg_temp.refused('two payouts to one shop at once', '23505', $$insert into business_settlements (branch_id, currency, payout_account_id, period_to, net, prepared_by, provider) values ('00000000-0000-0000-0000-0000000000e1', 'KES', '00000000-0000-0000-0005-000000000001', now(), 5, 'system', 'mpesa')$$);
select pg_temp.refused('a payout sent that nobody approved', '23514', $$update business_settlements set status = 'sending'$$);
insert into subsidy_budgets values ('KE:2026-12', 'KE', '[2026-12-01,2027-01-01)', 30000);
select pg_temp.refused('spending past the subsidy budget', '23514', $$update subsidy_budgets set used = 30001$$);

-- Delivery
insert into delivery_trips (id, country, branch_id, rider_id, status, pickup, distance_km, earnings, earning_lines) values
  ('00000000-0000-0000-0006-000000000001', 'KE', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b2', 'accepted', 'point(39.7 -4.03)', 1, 75, '[]');
select pg_temp.refused('a rider on two trips at once', '23505', $$insert into delivery_trips (country, branch_id, rider_id, status, pickup, distance_km, earnings, earning_lines) values ('KE', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b2', 'accepted', 'point(39.7 -4.03)', 1, 75, '[]')$$);
select pg_temp.is('a pin inside Nyali is in its zone', (select flat_fee::text from delivery_zones where active and st_covers(area, 'point(39.705 -4.03)'::geography)), '60');
select pg_temp.is('a pin in the sea is in none', (select flat_fee::text from delivery_zones where active and st_covers(area, 'point(39.80 -4.03)'::geography)), null);

-- One shop can't see or touch another
set local role kiosk_shop;
select pg_temp.is('with no branch set, a shop sees no orders', (select count(*)::text from orders), '0');
set local app.branch_id = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.is('a shop sees its own order only', (select string_agg(number, ',') from orders), 'K1');
select pg_temp.is('and its own stock only', (select count(*)::text from inventory), '1');
with u as (update products set price = 1 where name = 'Biryani' returning 1) select pg_temp.is('it can''t change another''s price', (select count(*)::text from u), '0');
select pg_temp.refused('adding a product to another shop', '42501', $$insert into products (branch_id, name, section, price) values ('00000000-0000-0000-0000-0000000000e2', 'x', 'x', 1)$$);
select pg_temp.refused('changing its own commission', '42501', $$update orders set commission = 0$$);
select pg_temp.refused('reading the ledger', '42501', $$select * from ledger_entries$$);
update orders set status = 'accepted';
select pg_temp.is('it can accept its order', (select status::text from orders), 'accepted');
set local role kiosk_api;
select pg_temp.refused('the API itself editing the ledger', '42501', $$update ledger_entries set amount = 1$$);
select pg_temp.refused('the API itself emptying the audit log', '42501', $$truncate audit_logs$$);
rollback;
\echo 'All rules hold.'

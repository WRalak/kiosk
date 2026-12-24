-- KIOSK: the relational design. PostgreSQL 16 with PostGIS.
--
-- KIOSK runs on MongoDB today. This is the design it would move to, and ADR 0001 says what would make that worth doing.
-- It is kept as SQL that a real server accepts, and target-schema.test.sql attacks its rules. Nothing uses it yet.
--
-- Every table's comment has three parts: what it is for | how a row is removed | how long it is kept.
-- Money is a bigint in the currency's smallest unit that KIOSK counts (shillings, pesewas). There is no numeric or float
-- money anywhere.

create extension if not exists postgis;
create extension if not exists pg_trgm;
create extension if not exists citext;
create extension if not exists btree_gist;

create domain money_amount as bigint check (value >= 0);
create domain currency_code as char(3) check (value ~ '^[A-Z]{3}$');
create domain country_code as char(2) check (value ~ '^[A-Z]{2}$');
create domain e164 as text check (value ~ '^[1-9][0-9]{7,14}$');
create domain percent as numeric(5, 2) check (value between 0 and 100);
create domain key_hash as text check (length(value) between 40 and 100);

create type order_status as enum (
  'pending', 'accepted', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way',
  'delivered', 'cancelled', 'rejected');
create type order_payment_status as enum ('unpaid', 'processing', 'paid', 'failed', 'refunded');
create type payment_status as enum ('pending', 'confirmed', 'failed', 'expired');
create type payout_status as enum ('waiting', 'sending', 'unknown', 'failed', 'paid', 'cancelled');
create type review_status as enum ('pending', 'approved', 'rejected');
create type delivery_mode as enum ('kiosk_rider', 'own_staff', 'pickup');
create type vehicle_type as enum ('motorbike', 'bicycle', 'tuktuk', 'car', 'van');
create type trip_status as enum ('offered', 'accepted', 'picked_up', 'completed', 'cancelled');
create type drop_status as enum ('waiting', 'delivered', 'failed', 'cancelled');
create type account_kind as enum ('asset', 'liability', 'equity', 'revenue', 'expense');

-- Shared rules ---------------------------------------------------------------------------------------------------------

create function touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create function refuse_change() returns trigger language plpgsql as $$
begin raise exception '% is history and can''t be changed or deleted', tg_table_name using errcode = '42501'; end $$;

-- Places ---------------------------------------------------------------------------------------------------------------

create table countries (
  code country_code primary key,
  name text not null,
  currency currency_code not null,
  minor_units smallint not null check (minor_units in (1, 100)),
  time_zone text not null,
  phone_prefix text not null,
  phone_pattern text not null,
  is_open boolean not null default false,
  opened_at timestamptz,
  opened_by uuid,
  unique (code, currency)
);
comment on table countries is 'A market: its money, clock, phone numbers and whether it is open|closed, never deleted|for ever';

create table country_checks (
  country country_code not null references countries,
  check_name text not null check (check_name in ('payments', 'legal', 'operations', 'currency')),
  note text not null,
  signed_by uuid not null,
  signed_at timestamptz not null default now(),
  primary key (country, check_name)
);
comment on table country_checks is 'Who signed for each thing that must be right before a country opens|replaced when signed again; the audit log keeps the old one|for ever';

create table regions (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  name text not null,
  unique (country, name),
  unique (id, country)
);
comment on table regions is 'County, region or state|never while used|for ever';

create table cities (
  id uuid primary key default gen_random_uuid(),
  region_id uuid not null,
  country country_code not null,
  name text not null,
  foreign key (region_id, country) references regions (id, country),
  unique (region_id, name),
  unique (id, country)
);
comment on table cities is 'City or town|never while used|for ever';

create table neighbourhoods (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null,
  country country_code not null,
  name text not null,
  centre geography(point, 4326) not null,
  active boolean not null default true,
  foreign key (city_id, country) references cities (id, country),
  unique (city_id, name),
  unique (id, country)
);
create index neighbourhoods_centre on neighbourhoods using gist (centre);
comment on table neighbourhoods is 'Estate or neighbourhood people name in an address|switched off|for ever';

create table delivery_zones (
  id uuid primary key default gen_random_uuid(),
  neighbourhood_id uuid not null unique,
  country country_code not null,
  area geography(polygon, 4326) not null,
  flat_fee money_amount not null,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  foreign key (neighbourhood_id, country) references neighbourhoods (id, country)
);
create index delivery_zones_area on delivery_zones using gist (area) where active;
create trigger touch before update on delivery_zones for each row execute function touch();
comment on table delivery_zones is 'The area KIOSK delivers to, drawn on the map|switched off|for ever';

-- People ---------------------------------------------------------------------------------------------------------------

create table users (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  phone e164,
  name text not null default '',
  email citext,
  language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deletion_requested_at timestamptz,
  purge_after timestamptz,
  purged_at timestamptz,
  check ((phone is null) = (deletion_requested_at is not null)),
  unique (id, country)
);
create unique index users_phone on users (phone) where phone is not null;
create index users_to_purge on users (purge_after) where purged_at is null;
create trigger touch before update on users for each row execute function touch();
comment on table users is 'A person, known by their phone number|soft: name, phone and email go at once, the row stays so orders still add up|personal data 30 days after deletion';

create table user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  app text check (app in ('customer', 'business', 'rider')),
  access_hash key_hash not null unique,
  access_expires_at timestamptz not null,
  refresh_hash key_hash not null unique,
  parent_hash key_hash,
  refresh_used boolean not null default false,
  push_token text,
  device text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index user_sessions_user on user_sessions (user_id);
create index user_sessions_parent on user_sessions (parent_hash) where parent_hash is not null;
create index user_sessions_expiry on user_sessions (expires_at);
comment on table user_sessions is 'One signed-in app on one phone. Only hashes of its keys|deleted on sign-out or account deletion|30 days';

create table spent_refresh_keys (
  key_hash key_hash primary key,
  session_id uuid not null references user_sessions on delete cascade,
  spent_at timestamptz not null default now()
);
create index spent_refresh_keys_session on spent_refresh_keys (session_id);
comment on table spent_refresh_keys is 'Old refresh keys. One coming back means it was copied, and ends the session|with the session|30 days';

create table otp_codes (
  phone e164 primary key,
  code_hash key_hash not null,
  attempts smallint not null default 0 check (attempts <= 5),
  last_sent_at timestamptz not null,
  expires_at timestamptz not null
);
comment on table otp_codes is 'The sign-in code waiting for a number|deleted when used|5 minutes';

create table sign_in_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('sent', 'verified', 'wrong_code', 'refused')),
  phone_hash key_hash not null,
  device_hash key_hash,
  ip_hash key_hash not null,
  reason text,
  at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sign_in_events_phone on sign_in_events (phone_hash, at desc);
create index sign_in_events_device on sign_in_events (device_hash, at desc) where device_hash is not null;
create index sign_in_events_ip on sign_in_events (ip_hash, at desc);
comment on table sign_in_events is 'What happened when people signed in, as keyed hashes, to spot abuse|by age|7 days, or 90 for a success';

create table admin_users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  name text not null,
  password_hash text not null,
  totp_secret_encrypted text not null,
  last_totp_step bigint not null default 0,
  failed_attempts smallint not null default 0,
  locked_until timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table admin_users is 'KIOSK staff|switched off, so the audit log still names them|for ever';

create table admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references admin_users on delete cascade,
  token_hash key_hash not null unique,
  expires_at timestamptz not null
);
create index admin_sessions_user on admin_sessions (admin_user_id);
comment on table admin_sessions is 'A signed-in member of staff|deleted on sign-out|8 hours';

create table roles (
  key text primary key,
  audience text not null check (audience in ('app', 'staff', 'admin')),
  label text not null
);
comment on table roles is 'Every role: app roles, a shop''s staff and KIOSK''s own|never|for ever';

create table permissions (
  key text primary key,
  description text not null
);
comment on table permissions is 'One thing a role may do|never|for ever';

create table role_permissions (
  role text not null references roles,
  permission text not null references permissions,
  primary key (role, permission)
);
create index role_permissions_permission on role_permissions (permission);
comment on table role_permissions is 'What each role may do|with the role|for ever';

create table admin_user_roles (
  admin_user_id uuid not null references admin_users on delete cascade,
  country country_code not null references countries,
  role text not null references roles,
  primary key (admin_user_id, country)
);
create index admin_user_roles_role on admin_user_roles (role);
comment on table admin_user_roles is 'What a member of staff is, in each country they work in|deleted, and audited|while employed';

create table user_roles (
  user_id uuid not null references users on delete cascade,
  role text not null references roles,
  status review_status not null,
  decided_by uuid references admin_users,
  decided_at timestamptz,
  note text,
  primary key (user_id, role),
  check (role in ('customer', 'business', 'rider')),
  check (role = 'customer' or status = 'pending' or decided_by is not null)
);
create index user_roles_waiting on user_roles (role, status);
comment on table user_roles is 'Which apps a person may use, and who approved it|deleted with the account|while the account exists';

create table uploads (
  key text primary key,
  owner_id uuid not null references users,
  purpose text not null check (purpose in ('document', 'product', 'proof')),
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  attached boolean not null default false,
  created_at timestamptz not null default now()
);
create index uploads_owner on uploads (owner_id);
comment on table uploads is 'A file someone was allowed to send. The file itself is in the bucket|deleted with the file|with what it is attached to';

-- Customers ------------------------------------------------------------------------------------------------------------

create table customers (
  user_id uuid primary key,
  country country_code not null,
  referral_code text unique,
  credit money_amount not null default 0,
  created_at timestamptz not null default now(),
  foreign key (user_id, country) references users (id, country),
  unique (user_id, country)
);
comment on table customers is 'What only a customer has. credit is a running total of customer_credit_moves|with the person|30 days after deletion';

create table customer_preferences (
  customer_id uuid primary key references customers on delete cascade,
  push_orders boolean not null default true,
  push_offers boolean not null default false,
  updated_at timestamptz not null default now()
);
comment on table customer_preferences is 'What they want to hear about|deleted with the account|while the account exists';

create table customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null,
  country country_code not null,
  neighbourhood_id uuid not null,
  label text not null,
  street text,
  building text,
  house text,
  landmark text not null check (length(landmark) >= 3),
  directions text,
  contact_phone e164,
  location geography(point, 4326),
  created_at timestamptz not null default now(),
  foreign key (customer_id, country) references customers (user_id, country) on delete cascade,
  foreign key (neighbourhood_id, country) references neighbourhoods (id, country)
);
create index customer_addresses_customer on customer_addresses (customer_id);
comment on table customer_addresses is 'Where someone wants things brought. Only a neighbourhood and a landmark are needed|deleted; orders keep their own copy|while the account exists';

create table customer_credit_moves (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  customer_id uuid not null references customers,
  change bigint not null check (change <> 0),
  kind text not null check (kind in ('referral', 'loyalty', 'order', 'returned', 'goodwill')),
  order_id uuid,
  at timestamptz not null default now()
);
create index customer_credit_moves_customer on customer_credit_moves (customer_id, at desc);
create index customer_credit_moves_order on customer_credit_moves (order_id);
create trigger history before update or delete on customer_credit_moves for each row execute function refuse_change();
comment on table customer_credit_moves is 'Every change to KIOSK credit|never|7 years';

create table loyalty_lots (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers,
  order_id uuid not null unique,
  earned integer not null check (earned > 0),
  remaining integer not null check (remaining between 0 and earned),
  expires_at timestamptz not null
);
create index loyalty_lots_oldest on loyalty_lots (customer_id, expires_at) where remaining > 0;
comment on table loyalty_lots is 'Points from one order, used oldest first|never|2 years after they expire';

create table loyalty_moves (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers,
  change integer not null check (change <> 0),
  kind text not null check (kind in ('earned', 'redeemed', 'expired', 'refunded')),
  order_id uuid,
  at timestamptz not null default now()
);
create index loyalty_moves_customer on loyalty_moves (customer_id, at desc);
create index loyalty_moves_order on loyalty_moves (order_id);
create trigger history before update or delete on loyalty_moves for each row execute function refuse_change();
comment on table loyalty_moves is 'Every change to points|never|2 years';

-- Businesses -----------------------------------------------------------------------------------------------------------

create table categories (
  key text primary key,
  label text not null,
  needs_licence boolean not null default false
);
comment on table categories is 'Every kind of business KIOSK knows|never|for ever';

create table country_categories (
  country country_code not null references countries,
  category text not null references categories,
  shown boolean not null default true,
  position smallint not null,
  primary key (country, category)
);
create index country_categories_category on country_categories (category);
comment on table country_categories is 'Which categories a country shows, in order|switched off|for ever';

create table businesses (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  legal_name text not null,
  tax_number text not null,
  category text not null references categories,
  is_review boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, country)
);
create index businesses_category on businesses (country, category);
comment on table businesses is 'Who KIOSK has an agreement with, and pays|never; its branches close|7 years after the last order';

create table business_branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  country country_code not null,
  neighbourhood_id uuid not null,
  name text not null,
  landmark text not null,
  phone e164,
  location geography(point, 4326),
  cover_key text,
  opens_at time not null,
  closes_at time not null,
  is_taking_orders boolean not null default false,
  minimum_order money_amount not null default 0,
  delivery_modes delivery_mode[] not null check (cardinality(delivery_modes) > 0),
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  payouts_on_hold boolean not null default false,
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (business_id, country) references businesses (id, country),
  foreign key (neighbourhood_id, country) references neighbourhoods (id, country),
  unique (id, country)
);
create index business_branches_business on business_branches (business_id);
create index business_branches_near on business_branches using gist (location) where status = 'active';
create index business_branches_list on business_branches (country, neighbourhood_id) where status = 'active';
create index business_branches_name on business_branches using gin (name gin_trgm_ops);
create trigger touch before update on business_branches for each row execute function touch();
comment on table business_branches is 'One place that sells: its own stock, staff, hours and approval|suspended, never deleted|7 years after the last order';

create table business_staff (
  branch_id uuid not null references business_branches,
  user_id uuid not null references users,
  role text not null references roles,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (branch_id, user_id)
);
create index business_staff_user on business_staff (user_id) where active;
create index business_staff_role on business_staff (role);
comment on table business_staff is 'Who works in a branch, and as what|switched off, so old sales still name them|with the branch';

create table business_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses,
  kind text not null check (kind in ('national_id', 'business_permit', 'shop_front', 'pharmacy_licence')),
  file_key text not null references uploads,
  verified_by uuid references admin_users,
  verified_at timestamptz,
  expires_on date,
  created_at timestamptz not null default now()
);
create index business_documents_business on business_documents (business_id);
create index business_documents_expiring on business_documents (expires_on) where expires_on is not null;
create index business_documents_file on business_documents (file_key);
comment on table business_documents is 'Identity and permits. The files are private|deleted 30 days after the account|while trading';

create table business_verifications (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references business_branches,
  status review_status not null default 'pending',
  submitted_by uuid not null references users,
  submitted_at timestamptz not null default now(),
  decided_by uuid references admin_users,
  decided_at timestamptz,
  note text,
  check ((status = 'pending') = (decided_by is null))
);
create index business_verifications_waiting on business_verifications (submitted_at) where status = 'pending';
create index business_verifications_branch on business_verifications (branch_id);
comment on table business_verifications is 'Each application, and who decided it|never|7 years';

create table business_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses,
  kind text not null check (kind in ('till', 'paybill', 'mobile_money', 'bank')),
  destination text not null,
  account_reference text,
  set_by uuid not null references admin_users,
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  check (valid_to is null or valid_to > valid_from)
);
create unique index business_payout_accounts_current on business_payout_accounts (business_id) where valid_to is null;
comment on table business_payout_accounts is 'Where a business is paid. A change adds a row, so every old payout can be explained|ended, never deleted|7 years';

-- Things for sale ------------------------------------------------------------------------------------------------------

create table products (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references business_branches,
  name text not null,
  description text not null default '',
  section text not null,
  price money_amount not null,
  was_price money_amount,
  available boolean not null default true,
  blocked boolean not null default false,
  needs_prescription boolean not null default false,
  adults_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (was_price is null or was_price > price),
  unique (id, branch_id)
);
create index products_menu on products (branch_id, section, name) where deleted_at is null;
create index products_name on products using gin (name gin_trgm_ops) where deleted_at is null and available;
create trigger touch before update on products for each row execute function touch();
comment on table products is 'Something a branch sells|soft: old orders still point to it|7 years after the last order';

create table product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products on delete cascade,
  kind text not null default 'variant' check (kind in ('variant', 'addon')),
  label text not null,
  price money_amount not null,
  position smallint not null default 0,
  unique (product_id, kind, label)
);
comment on table product_variants is 'Sizes, which replace the price, and extras, which add to it|deleted; orders keep their own copy|with the product';

create table product_images (
  product_id uuid not null references products on delete cascade,
  position smallint not null,
  file_key text not null references uploads,
  primary key (product_id, position)
);
create index product_images_file on product_images (file_key);
comment on table product_images is 'Photos, in order. Three sizes of each are in the bucket|deleted with the files|with the product';

create table product_attributes (
  product_id uuid not null references products on delete cascade,
  key text not null,
  value text not null,
  primary key (product_id, key)
);
create index product_attributes_find on product_attributes (key, value);
comment on table product_attributes is 'Facts some categories need: brand, voltage, active ingredient, cylinder size|deleted|with the product';

create table inventory (
  product_id uuid primary key references products,
  on_hand integer not null check (on_hand >= 0),
  low_at integer not null default 0 check (low_at >= 0),
  updated_at timestamptz not null default now()
);
create trigger touch before update on inventory for each row execute function touch();
comment on table inventory is 'How many there are. Held when an order is placed. The database refuses to go below zero|with the product|with the product';

create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products,
  change integer not null check (change <> 0),
  balance integer not null check (balance >= 0),
  reason text not null check (reason in ('restock', 'adjustment', 'damaged', 'return', 'order', 'counter')),
  order_id uuid,
  by_user uuid references users,
  at timestamptz not null default now()
);
create index inventory_movements_product on inventory_movements (product_id, at desc);
create index inventory_movements_order on inventory_movements (order_id);
create index inventory_movements_by on inventory_movements (by_user);
create trigger history before update or delete on inventory_movements for each row execute function refuse_change();
comment on table inventory_movements is 'Every change to stock, and why|never|2 years';

create table product_reports (
  product_id uuid not null references products,
  user_id uuid not null references users on delete cascade,
  reason text not null,
  at timestamptz not null default now(),
  primary key (product_id, user_id)
);
create index product_reports_user on product_reports (user_id);
comment on table product_reports is 'A customer says a listing is wrong|with the account|while the account exists';

-- Baskets --------------------------------------------------------------------------------------------------------------

create table carts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers on delete cascade,
  branch_id uuid not null references business_branches,
  share_code text unique,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (customer_id, branch_id)
);
create index carts_branch on carts (branch_id);
create index carts_expiry on carts (expires_at);
comment on table carts is 'A basket kept on the server, so it follows someone to another phone or is shared by a group. The app''s own copy still works offline|deleted when ordered|30 days, or 1 for a group';

create table cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references carts on delete cascade,
  added_by uuid not null references users on delete cascade,
  product_id uuid not null references products on delete cascade,
  variant_id uuid references product_variants on delete cascade,
  addon_ids uuid[] not null default '{}',
  quantity smallint not null check (quantity between 1 and 99),
  note text
);
create index cart_items_cart on cart_items (cart_id);
create index cart_items_product on cart_items (product_id);
create index cart_items_variant on cart_items (variant_id);
create index cart_items_by on cart_items (added_by);
comment on table cart_items is 'What is in a basket. It has no prices: those are worked out when asked|with the basket|with the basket';

create table saved_carts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers on delete cascade,
  branch_id uuid not null references business_branches,
  name text not null,
  items jsonb not null,
  created_at timestamptz not null default now()
);
create index saved_carts_customer on saved_carts (customer_id);
create index saved_carts_branch on saved_carts (branch_id);
comment on table saved_carts is 'A list to buy again, such as "Monthly shopping"|deleted|while the account exists';

create table customer_favourites (
  customer_id uuid not null references customers on delete cascade,
  branch_id uuid not null references business_branches,
  created_at timestamptz not null default now(),
  primary key (customer_id, branch_id)
);
create index customer_favourites_branch on customer_favourites (branch_id);
comment on table customer_favourites is 'Shops someone has saved|deleted|while the account exists';

-- Offers ---------------------------------------------------------------------------------------------------------------

create table promotions (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  branch_id uuid references business_branches,
  name text not null,
  kind text not null check (kind in ('percent', 'fixed', 'bogo', 'deal', 'free_delivery')),
  value money_amount not null default 0,
  minimum_spend money_amount not null default 0,
  maximum_discount money_amount,
  budget money_amount,
  spent money_amount not null default 0,
  first_order_only boolean not null default false,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  active boolean not null default true,
  check (ends_at > starts_at),
  check (budget is null or spent <= budget),
  check (kind <> 'percent' or value between 1 and 100)
);
create index promotions_branch on promotions (branch_id) where active;
create index promotions_country on promotions (country, ends_at) where active;
comment on table promotions is 'An offer. Without a branch it is KIOSK''s, and KIOSK pays for it|switched off|7 years';

create table promotion_products (
  promotion_id uuid not null references promotions on delete cascade,
  product_id uuid not null references products,
  primary key (promotion_id, product_id)
);
create index promotion_products_product on promotion_products (product_id);
comment on table promotion_products is 'What an offer covers. None means everything|with the offer|7 years';

create table coupons (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid not null references promotions,
  country country_code not null references countries,
  code citext not null,
  maximum_uses integer check (maximum_uses > 0),
  per_customer integer check (per_customer > 0),
  active boolean not null default true
);
create unique index coupons_code on coupons (country, code) where active;
create index coupons_promotion on coupons (promotion_id);
comment on table coupons is 'A code that opens an offer|switched off|7 years';

create table coupon_uses (
  coupon_id uuid not null references coupons,
  phone_hash key_hash not null,
  order_id uuid not null,
  first_order boolean not null default false,
  primary key (coupon_id, order_id)
);
create unique index coupon_uses_first on coupon_uses (coupon_id, phone_hash) where first_order;
create index coupon_uses_order on coupon_uses (order_id);
comment on table coupon_uses is 'Who used a code, as a keyed hash that outlives the account|deleted if the order is cancelled|7 years';

create table referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references customers,
  friend_id uuid not null unique references customers,
  friend_phone_hash key_hash not null unique,
  status text not null default 'waiting' check (status in ('waiting', 'rewarded', 'held', 'refused')),
  reason text,
  order_id uuid,
  rewarded_at timestamptz,
  check (referrer_id <> friend_id)
);
create index referrals_referrer on referrals (referrer_id);
create index referrals_order on referrals (order_id);
comment on table referrals is 'Who invited whom. One for each phone, ever|never|7 years';

create table commission_rules (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  category text references categories,
  business_id uuid references businesses,
  rate percent not null,
  is_promotional boolean not null default false,
  effective_from timestamptz not null,
  effective_to timestamptz,
  note text,
  set_by uuid references admin_users,
  created_at timestamptz not null default now(),
  check (category is null or business_id is null),
  check (is_promotional or effective_to is null)
);
create index commission_rules_lookup on commission_rules (country, category, business_id, effective_from desc);
create index commission_rules_business on commission_rules (business_id);
create trigger history before update or delete on commission_rules for each row execute function refuse_change();
comment on table commission_rules is 'A commission rate, from a date. The newest that fits applies|never|7 years';

-- Riders ---------------------------------------------------------------------------------------------------------------

create table riders (
  user_id uuid primary key,
  country country_code not null,
  neighbourhood_id uuid not null,
  status text not null default 'offline' check (status in ('offline', 'online', 'on_delivery')),
  suspended boolean not null default false,
  payouts_on_hold boolean not null default false,
  cash_in_hand money_amount not null default 0,
  emergency_name text,
  emergency_phone e164,
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  foreign key (user_id, country) references users (id, country),
  foreign key (neighbourhood_id, country) references neighbourhoods (id, country),
  unique (user_id, country)
);
create index riders_online on riders (country, neighbourhood_id) where status = 'online' and not suspended;
comment on table riders is 'What only a rider has. cash_in_hand is a running total the ledger is checked against|suspended|personal data 30 days after deletion';

create table rider_vehicles (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references riders,
  kind vehicle_type not null,
  plate text,
  active boolean not null default true,
  check (kind = 'bicycle' or plate is not null)
);
create unique index rider_vehicles_current on rider_vehicles (rider_id) where active;
comment on table rider_vehicles is 'What they ride now, and before|switched off|30 days after deletion';

create table rider_documents (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references riders,
  kind text not null check (kind in ('national_id', 'driving_licence', 'insurance')),
  file_key text not null references uploads,
  verified_by uuid references admin_users,
  verified_at timestamptz,
  expires_on date
);
create index rider_documents_rider on rider_documents (rider_id);
create index rider_documents_expiring on rider_documents (expires_on) where expires_on is not null;
create index rider_documents_file on rider_documents (file_key);
comment on table rider_documents is 'Identity, licence and insurance. The files are private|deleted 30 days after the account|while riding';

create table rider_locations (
  rider_id uuid primary key references riders on delete cascade,
  location geography(point, 4326) not null,
  seen_at timestamptz not null
);
create index rider_locations_near on rider_locations using gist (location);
comment on table rider_locations is 'Where a rider is now. The row exists only while they are online|deleted on going offline|while online';

-- Orders ---------------------------------------------------------------------------------------------------------------

create table orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  country country_code not null,
  currency currency_code not null,
  customer_id uuid not null,
  branch_id uuid not null,
  client_key uuid not null,
  status order_status not null default 'pending',
  payment_status order_payment_status not null default 'unpaid',
  payment_method text not null,
  subtotal money_amount not null,
  discount money_amount not null default 0,
  delivery_fee money_amount not null default 0,
  service_fee money_amount not null default 0,
  credit_used money_amount not null default 0,
  total money_amount not null,
  commission_rate percent not null,
  commission money_amount not null,
  commission_rule_id uuid references commission_rules,
  delivery_mode delivery_mode,
  distance_km numeric(6, 2),
  scheduled_for timestamptz,
  address jsonb,
  drop_point geography(point, 4326),
  instructions text,
  delivery_pin_hash key_hash not null,
  is_review boolean not null default false,
  placed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz,
  foreign key (country, currency) references countries (code, currency),
  foreign key (customer_id, country) references customers (user_id, country),
  foreign key (branch_id, country) references business_branches (id, country),
  unique (customer_id, client_key),
  unique (id, currency),
  check (total = subtotal + delivery_fee + service_fee - discount - credit_used),
  check ((status = 'delivered') = (delivered_at is not null))
);
create index orders_customer on orders (customer_id, placed_at desc);
create index orders_branch on orders (branch_id, placed_at desc);
create index orders_open on orders (country, status, updated_at) where status not in ('delivered', 'cancelled', 'rejected');
create index orders_delivered on orders (country, delivered_at desc) where delivered_at is not null;
create index orders_rule on orders (commission_rule_id);
create trigger touch before update on orders for each row execute function touch();
comment on table orders is 'An order, with its amounts and rates fixed when it was placed|never; the address and note go 30 days after the account is deleted|7 years';

alter table customer_credit_moves add foreign key (order_id) references orders;
alter table loyalty_lots add foreign key (order_id) references orders;
alter table loyalty_moves add foreign key (order_id) references orders;
alter table inventory_movements add foreign key (order_id) references orders;
alter table coupon_uses add foreign key (order_id) references orders;
alter table referrals add foreign key (order_id) references orders;

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  product_id uuid not null references products,
  name text not null,
  variant text,
  addons jsonb not null default '[]',
  note text,
  quantity smallint not null check (quantity > 0),
  unit_price money_amount not null
);
create index order_items_order on order_items (order_id);
create index order_items_product on order_items (product_id);
comment on table order_items is 'What was ordered, with the name and price it had then|never|7 years';

create table order_status_transitions (
  from_status order_status not null,
  to_status order_status not null,
  primary key (from_status, to_status)
);
insert into order_status_transitions values
  ('pending', 'accepted'), ('pending', 'rejected'), ('pending', 'cancelled'),
  ('accepted', 'preparing'), ('accepted', 'cancelled'),
  ('preparing', 'ready'), ('preparing', 'cancelled'),
  ('ready', 'rider_assigned'), ('ready', 'on_the_way'), ('ready', 'delivered'), ('ready', 'cancelled'),
  ('rider_assigned', 'ready'), ('rider_assigned', 'picked_up'), ('rider_assigned', 'cancelled'),
  ('picked_up', 'on_the_way'), ('picked_up', 'delivered'), ('picked_up', 'cancelled'),
  ('on_the_way', 'delivered'), ('on_the_way', 'cancelled');
comment on table order_status_transitions is 'Every step an order may take. Anything else is refused by the database|never|for ever';

create function check_order_step() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and not exists (
    select 1 from order_status_transitions t where t.from_status = old.status and t.to_status = new.status)
  then raise exception 'An order can''t go from % to %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger step before update of status on orders for each row execute function check_order_step();

create table order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders,
  status order_status not null,
  actor text not null,
  at timestamptz not null default now()
);
create index order_status_history_order on order_status_history (order_id, at);
create trigger history before update or delete on order_status_history for each row execute function refuse_change();
comment on table order_status_history is 'Each step, when, and who took it|never|7 years';

create table order_cancellations (
  order_id uuid primary key references orders,
  by_whom text not null check (by_whom in ('customer', 'business', 'rider', 'staff', 'system')),
  reason text not null,
  fail_reason text check (fail_reason in ('no_answer', 'bad_address', 'refused', 'no_cash', 'unsafe')),
  at timestamptz not null default now()
);
comment on table order_cancellations is 'Why an order ended without being delivered|never|7 years';

create table order_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  author_id uuid not null references admin_users,
  note text not null,
  at timestamptz not null default now()
);
create index order_notes_order on order_notes (order_id);
create index order_notes_author on order_notes (author_id);
comment on table order_notes is 'What staff write about an order. Never shown to customers|never|7 years';

create table order_promotions (
  order_id uuid not null references orders,
  promotion_id uuid not null references promotions,
  coupon_id uuid references coupons,
  amount money_amount not null,
  funded_by text not null check (funded_by in ('business', 'kiosk')),
  primary key (order_id, promotion_id)
);
create index order_promotions_promotion on order_promotions (promotion_id);
create index order_promotions_coupon on order_promotions (coupon_id);
comment on table order_promotions is 'Which offers an order used, and who pays for each|never|7 years';

create table order_ratings (
  order_id uuid primary key references orders,
  branch_id uuid not null references business_branches,
  stars smallint not null check (stars between 1 and 5),
  at timestamptz not null default now()
);
create index order_ratings_branch on order_ratings (branch_id, at desc);
comment on table order_ratings is 'What the customer thought|never|7 years';

create table order_economics (
  order_id uuid primary key references orders,
  expected_fee money_amount not null,
  expected_rider_pay money_amount not null,
  expected_costs money_amount not null,
  expected_margin bigint not null,
  subsidy_reserved money_amount not null default 0,
  subsidy_used money_amount,
  budget_key text,
  check (subsidy_used is null or subsidy_used <= subsidy_reserved)
);
comment on table order_economics is 'What the delivery was expected to make, and what the subsidy budget covered|never|7 years';

create table counter_sales (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references business_branches,
  sold_by uuid not null references users,
  client_key uuid not null,
  items jsonb not null,
  total money_amount not null,
  method text not null check (method in ('cash', 'mobile_money', 'credit')),
  reference text,
  voided_at timestamptz,
  voided_by uuid references users,
  at timestamptz not null default now(),
  unique (branch_id, client_key),
  check ((voided_at is null) = (voided_by is null))
);
create unique index counter_sales_reference on counter_sales (branch_id, reference) where reference is not null;
create index counter_sales_day on counter_sales (branch_id, at desc);
create index counter_sales_by on counter_sales (sold_by);
comment on table counter_sales is 'A sale in the shop, outside KIOSK. None of this money is KIOSK''s|crossed out, never deleted|the shop''s choice, at most 7 years';

-- Delivery -------------------------------------------------------------------------------------------------------------

create table delivery_trips (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  branch_id uuid not null references business_branches,
  rider_id uuid references riders,
  status trip_status not null default 'offered',
  pickup geography(point, 4326) not null,
  distance_km numeric(6, 2) not null,
  earnings money_amount not null,
  earning_lines jsonb not null,
  accepted_at timestamptz,
  arrived_at timestamptz,
  picked_up_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status in ('accepted', 'picked_up', 'completed')) = (rider_id is not null))
);
create unique index delivery_trips_one_each on delivery_trips (rider_id) where status in ('accepted', 'picked_up');
create index delivery_trips_offers on delivery_trips using gist (pickup) where status = 'offered';
create index delivery_trips_branch on delivery_trips (branch_id, created_at desc);
create index delivery_trips_rider on delivery_trips (rider_id, created_at desc);
comment on table delivery_trips is 'One pickup and up to three deliveries. A rider has one at a time|never|7 years';

create table deliveries (
  order_id uuid primary key references orders,
  trip_id uuid not null references delivery_trips,
  position smallint not null check (position between 1 and 3),
  drop_point geography(point, 4326) not null,
  collect_cash money_amount not null default 0,
  status drop_status not null default 'waiting',
  done_at timestamptz,
  unique (trip_id, position)
);
comment on table deliveries is 'One order on a trip|never|7 years';

create table delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references delivery_trips,
  rider_id uuid not null references riders,
  outcome text not null check (outcome in ('accepted', 'declined', 'released', 'taken_back')),
  reason text,
  decided_by uuid references admin_users,
  at timestamptz not null default now()
);
create index delivery_assignments_trip on delivery_assignments (trip_id);
create index delivery_assignments_rider on delivery_assignments (rider_id, at desc);
create index delivery_assignments_staff on delivery_assignments (decided_by);
create trigger history before update or delete on delivery_assignments for each row execute function refuse_change();
comment on table delivery_assignments is 'Who was offered a trip and what they did, so it isn''t offered to them again|never|2 years';

create table delivery_proofs (
  order_id uuid primary key references orders,
  kind text not null check (kind in ('pin', 'photo')),
  photo_key text references uploads,
  taken_at geography(point, 4326),
  flags text[] not null default '{}',
  at timestamptz not null default now(),
  check ((kind = 'photo') = (photo_key is not null))
);
create index delivery_proofs_photo on delivery_proofs (photo_key);
comment on table delivery_proofs is 'How KIOSK knows it was delivered. The PIN itself is never here|never|7 years; photos 90 days';

create table location_pings (
  trip_id uuid not null references delivery_trips on delete cascade,
  at timestamptz not null,
  location geography(point, 4326) not null,
  simulated boolean not null default false,
  primary key (trip_id, at)
);
create index location_pings_age on location_pings using brin (at);
comment on table location_pings is 'The way a rider went on one trip. Only while on it|by age|30 days';

-- Payments -------------------------------------------------------------------------------------------------------------

create table payments (
  id uuid primary key default gen_random_uuid(),
  country country_code not null,
  currency currency_code not null,
  purpose text not null check (purpose in ('order', 'cash_in', 'unmatched')),
  order_id uuid,
  rider_id uuid references riders,
  amount money_amount not null check (amount > 0),
  provider text not null check (provider in ('mpesa', 'airtel', 'mtn', 'paystack')),
  method text not null,
  payer_phone e164,
  provider_reference text not null,
  provider_receipt text,
  status payment_status not null default 'pending',
  result_code text,
  verified_at timestamptz,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (country, currency) references countries (code, currency),
  foreign key (order_id, currency) references orders (id, currency),
  unique (provider, provider_reference),
  unique (id, currency),
  check (purpose <> 'order' or order_id is not null),
  check (purpose <> 'cash_in' or rider_id is not null),
  check ((status = 'confirmed') = (verified_at is not null))
);
create unique index payments_receipt on payments (provider, provider_receipt) where provider_receipt is not null;
create unique index payments_one_prompt on payments (order_id) where status = 'pending';
create index payments_order on payments (order_id, currency);
create index payments_waiting on payments (created_at) where status = 'pending';
create index payments_unmatched on payments (created_at) where purpose = 'unmatched';
create index payments_rider on payments (rider_id);
create trigger touch before update on payments for each row execute function touch();
comment on table payments is 'Money asked for. Confirmed only after KIOSK asks the provider itself|never|7 years';

create table payment_attempts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments,
  kind text not null check (kind in ('start', 'check')),
  outcome text not null check (outcome in ('accepted', 'refused', 'no_answer', 'pending', 'confirmed', 'failed')),
  code text,
  at timestamptz not null default now()
);
create index payment_attempts_payment on payment_attempts (payment_id, at);
create trigger history before update or delete on payment_attempts for each row execute function refuse_change();
comment on table payment_attempts is 'Every time KIOSK asked a provider something, and the answer|never|2 years';

create table payment_callbacks (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_reference text not null,
  body_hash key_hash not null,
  body jsonb not null,
  payment_id uuid references payments,
  received_at timestamptz not null default now(),
  handled_at timestamptz,
  unique (provider, provider_reference, body_hash)
);
create index payment_callbacks_waiting on payment_callbacks (received_at) where handled_at is null;
create index payment_callbacks_payment on payment_callbacks (payment_id);
comment on table payment_callbacks is 'What providers sent. Only ever a reason to go and check. A repeat is refused by the unique rule|by age|1 year';

create table payment_reconciliations (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  provider text not null,
  day date not null,
  statement_amount bigint not null,
  ledger_amount bigint not null,
  difference bigint generated always as (statement_amount - ledger_amount) stored,
  explanation text,
  signed_by uuid references admin_users,
  signed_at timestamptz,
  unique (country, provider, day),
  check (signed_by is null or statement_amount = ledger_amount or explanation is not null)
);
create index payment_reconciliations_signer on payment_reconciliations (signed_by);
comment on table payment_reconciliations is 'A day of a provider''s statement against the ledger, and who signed it|never|7 years';

create table refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  currency currency_code not null,
  kind text not null check (kind in ('complaint', 'cancelled', 'overpayment')),
  amount money_amount not null check (amount > 0),
  reason text not null,
  status text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'paid')),
  borne_by text check (borne_by in ('business', 'kiosk')),
  business_view text check (business_view in ('agrees', 'disagrees')),
  business_part money_amount not null default 0,
  commission_back money_amount not null default 0,
  decided_by uuid references admin_users,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (order_id, currency) references orders (id, currency),
  unique (id, currency),
  check (business_part <= amount),
  check ((status = 'requested') = (decided_by is null))
);
create index refunds_order on refunds (order_id);
create index refunds_waiting on refunds (created_at) where status = 'requested';
create index refunds_decider on refunds (decided_by);
comment on table refunds is 'Money to give back, who bears it and who decided|never|7 years';

-- The books ------------------------------------------------------------------------------------------------------------

create table financial_accounts (
  id uuid primary key default gen_random_uuid(),
  country country_code not null,
  currency currency_code not null,
  code text not null,
  kind account_kind not null,
  foreign key (country, currency) references countries (code, currency),
  unique (country, code),
  unique (id, currency)
);
create index financial_accounts_money on financial_accounts (country, currency);
comment on table financial_accounts is 'The chart of accounts. Each country has its own set, in its own money|never|for ever';

create table ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  kind text not null,
  currency currency_code not null,
  status text not null default 'posted' check (status = 'posted'),
  actor text not null,
  reference text not null,
  order_id uuid,
  reverses uuid unique references ledger_transactions,
  simulated boolean not null default false,
  at timestamptz not null default now(),
  foreign key (order_id, currency) references orders (id, currency),
  unique (id, currency),
  check (reverses is distinct from id)
);
create index ledger_transactions_order on ledger_transactions (order_id, currency);
create index ledger_transactions_at on ledger_transactions (at desc);
create trigger history before update or delete on ledger_transactions for each row execute function refuse_change();
comment on table ledger_transactions is 'One thing that happened to money. A mistake is undone by a new one that reverses it|never|7 years';

create table ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null,
  account_id uuid not null,
  currency currency_code not null,
  side char(1) not null check (side in ('D', 'C')),
  amount money_amount not null check (amount > 0),
  branch_id uuid references business_branches,
  rider_id uuid references riders,
  customer_id uuid references customers,
  foreign key (transaction_id, currency) references ledger_transactions (id, currency),
  foreign key (account_id, currency) references financial_accounts (id, currency)
);
create index ledger_entries_transaction on ledger_entries (transaction_id, currency);
create index ledger_entries_account on ledger_entries (account_id, currency, id);
create index ledger_entries_branch on ledger_entries (branch_id, account_id) where branch_id is not null;
create index ledger_entries_rider on ledger_entries (rider_id, account_id) where rider_id is not null;
create index ledger_entries_customer on ledger_entries (customer_id) where customer_id is not null;
create trigger history before update or delete on ledger_entries for each row execute function refuse_change();
comment on table ledger_entries is 'The debits and credits of a transaction, all in one currency|never|7 years';

-- Checked when the database transaction ends, so its lines can be written one by one.
create function check_ledger_balance() returns trigger language plpgsql as $$
declare debits bigint; credits bigint;
begin
  select coalesce(sum(amount) filter (where side = 'D'), 0), coalesce(sum(amount) filter (where side = 'C'), 0)
    into debits, credits from ledger_entries
    where transaction_id = case tg_table_name when 'ledger_entries' then (to_jsonb(new) ->> 'transaction_id')::uuid
      else (to_jsonb(new) ->> 'id')::uuid end;
  if debits = 0 or debits <> credits then
    raise exception 'Ledger transaction does not balance: debits %, credits %', debits, credits using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function check_ledger_balance();
create constraint trigger balanced after insert on ledger_transactions
  deferrable initially deferred for each row execute function check_ledger_balance();

create table account_snapshots (
  account_id uuid not null references financial_accounts,
  day date not null,
  last_entry_id bigint not null,
  debits money_amount not null,
  credits money_amount not null,
  primary key (account_id, day)
);
comment on table account_snapshots is 'Totals at the end of a day, so a balance reads one row and today''s entries. Can be rebuilt|rebuilt|7 years';

create table business_settlements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references business_branches,
  currency currency_code not null,
  payout_account_id uuid not null references business_payout_accounts,
  period_from timestamptz,
  period_to timestamptz not null,
  net money_amount not null check (net > 0),
  status payout_status not null default 'waiting',
  prepared_by text not null,
  approved_by uuid references admin_users,
  request_id uuid unique,
  provider text not null,
  provider_receipt text,
  failure text,
  sent_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'paid') = (paid_at is not null)),
  check (status in ('waiting', 'cancelled') or approved_by is not null)
);
create unique index business_settlements_one_open on business_settlements (branch_id)
  where status in ('waiting', 'sending', 'unknown', 'failed');
create unique index business_settlements_receipt on business_settlements (provider, provider_receipt)
  where provider_receipt is not null;
create index business_settlements_branch on business_settlements (branch_id, created_at desc);
create index business_settlements_account on business_settlements (payout_account_id);
create index business_settlements_approver on business_settlements (approved_by);
comment on table business_settlements is 'Money sent to a branch for its sales. One on its way at a time, and a person approves it|cancelled before sending, never deleted|7 years';

create table rider_payouts (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references riders,
  currency currency_code not null,
  destination e164 not null,
  period_to timestamptz not null,
  gross money_amount not null,
  cash_kept money_amount not null default 0,
  net money_amount not null check (net > 0),
  status payout_status not null default 'waiting',
  prepared_by text not null,
  approved_by uuid references admin_users,
  request_id uuid unique,
  provider text not null,
  provider_receipt text,
  failure text,
  sent_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check (net = gross - cash_kept),
  check ((status = 'paid') = (paid_at is not null)),
  check (status in ('waiting', 'cancelled') or approved_by is not null)
);
create unique index rider_payouts_one_open on rider_payouts (rider_id)
  where status in ('waiting', 'sending', 'unknown', 'failed');
create unique index rider_payouts_receipt on rider_payouts (provider, provider_receipt)
  where provider_receipt is not null;
create index rider_payouts_rider on rider_payouts (rider_id, created_at desc);
create index rider_payouts_approver on rider_payouts (approved_by);
comment on table rider_payouts is 'A rider''s pay, less cash they still hold|cancelled before sending, never deleted|7 years';

create table refund_payouts (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid unique references refunds,
  payment_id uuid unique references payments,
  currency currency_code not null,
  destination e164 not null,
  amount money_amount not null check (amount > 0),
  status payout_status not null default 'waiting',
  approved_by uuid references admin_users,
  request_id uuid unique,
  provider text not null,
  provider_receipt text,
  failure text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check ((refund_id is null) <> (payment_id is null)),
  check ((status = 'paid') = (paid_at is not null))
);
create unique index refund_payouts_receipt on refund_payouts (provider, provider_receipt)
  where provider_receipt is not null;
create index refund_payouts_approver on refund_payouts (approved_by);
comment on table refund_payouts is 'A refund, or unmatched money, on its way back. Each can be sent back once|never|7 years';

create table platform_expenses (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null unique,
  currency currency_code not null,
  category text not null,
  description text not null,
  amount money_amount not null check (amount > 0),
  spent_on date not null,
  receipt_key text references uploads,
  recorded_by uuid not null references admin_users,
  foreign key (transaction_id, currency) references ledger_transactions (id, currency)
);
create index platform_expenses_when on platform_expenses (spent_on desc);
create index platform_expenses_receipt on platform_expenses (receipt_key);
create index platform_expenses_by on platform_expenses (recorded_by);
comment on table platform_expenses is 'What running KIOSK costs. Each is also in the ledger|reversed, never deleted|7 years';

create table subsidy_budgets (
  key text primary key,
  country country_code not null references countries,
  period daterange not null,
  allowed money_amount not null,
  used money_amount not null default 0,
  exclude using gist (country with =, period with &&),
  check (used <= allowed)
);
comment on table subsidy_budgets is 'What KIOSK will spend on loss-making deliveries in a period. The database refuses to pass it|never|7 years';

create table ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references business_branches,
  product_id uuid references products,
  placement text not null,
  title text not null,
  budget money_amount not null check (budget > 0),
  status text not null default 'review' check (status in ('review', 'approved', 'refused', 'stopped')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  impressions integer not null default 0,
  clicks integer not null default 0
);
create index ad_campaigns_branch on ad_campaigns (branch_id);
create index ad_campaigns_product on ad_campaigns (product_id);
create index ad_campaigns_running on ad_campaigns (placement, starts_at, ends_at) where status = 'approved';
comment on table ad_campaigns is 'A paid placement. Off at launch|stopped|7 years';

create table business_subscriptions (
  business_id uuid primary key references businesses,
  plan text not null default 'free',
  price money_amount not null default 0,
  renews_at timestamptz,
  status text not null default 'active' check (status in ('active', 'cancelling'))
);
comment on table business_subscriptions is 'The plan a business is on. Off at launch|ended|7 years';

-- Running the platform -------------------------------------------------------------------------------------------------

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  app text not null,
  dedupe_key text not null,
  title text not null,
  body text not null,
  path text,
  channel text check (channel in ('push', 'sms', 'none')),
  sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_inbox on notifications (user_id, created_at desc);
create index notifications_unsent on notifications (created_at) where sent_at is null;
comment on table notifications is 'What someone was told. The key stops the same news being sent twice|by age|90 days';

create table support_tickets (
  id uuid primary key default gen_random_uuid(),
  country country_code not null references countries,
  user_id uuid not null references users,
  order_id uuid references orders,
  app text not null check (app in ('customer', 'business', 'rider')),
  kind text not null default 'support' check (kind in ('support', 'safety')),
  message text not null,
  reply text,
  status text not null default 'open' check (status in ('open', 'resolved')),
  owner_id uuid references admin_users,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index support_tickets_open on support_tickets (country, kind, created_at) where status = 'open';
create index support_tickets_user on support_tickets (user_id);
create index support_tickets_order on support_tickets (order_id);
create index support_tickets_owner on support_tickets (owner_id);
comment on table support_tickets is 'Someone asked for help. A rider''s SOS is kind safety|never|2 years';

create table disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  opened_by uuid not null references users,
  refund_id uuid references refunds,
  message text not null,
  outcome text,
  status text not null default 'open' check (status in ('open', 'resolved')),
  owner_id uuid references admin_users,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index disputes_one_open on disputes (order_id) where status = 'open';
create index disputes_opener on disputes (opened_by);
create index disputes_refund on disputes (refund_id);
create index disputes_owner on disputes (owner_id);
comment on table disputes is 'A disagreement about an order. It never moves money by itself: a refund does|never|7 years';

create table audit_logs (
  id bigint generated always as identity primary key,
  country country_code references countries,
  actor text not null,
  actor_role text,
  action text not null,
  target text not null,
  ip inet,
  outcome text not null check (outcome in ('ok', 'denied', 'failed')),
  at timestamptz not null default now()
);
create index audit_logs_at on audit_logs (at desc);
create index audit_logs_actor on audit_logs (actor, at desc);
create trigger history before update or delete on audit_logs for each row execute function refuse_change();
comment on table audit_logs is 'Everything staff did, and what was refused|never|7 years';

create table system_settings (
  id bigint generated always as identity primary key,
  country country_code not null references countries,
  key text not null,
  value jsonb not null,
  effective_from timestamptz not null,
  note text,
  set_by uuid references admin_users,
  created_at timestamptz not null default now()
);
create index system_settings_current on system_settings (country, key, effective_from desc, id desc);
create trigger history before update or delete on system_settings for each row execute function refuse_change();
comment on table system_settings is 'Fees, pay, limits and languages, by version. The newest that has started applies|never|7 years';

create table outbox_events (
  id bigint generated always as identity primary key,
  topic text not null,
  subject_id uuid not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  attempts smallint not null default 0
);
create index outbox_events_waiting on outbox_events (id) where handled_at is null;
comment on table outbox_events is 'News saved in the same transaction as the change, and sent by a worker, so a crash loses nothing|by age|7 days after handling';

create table incidents (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  level text not null check (level in ('critical', 'warning')),
  title text not null,
  detail text not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  told_at timestamptz
);
create unique index incidents_one_open on incidents (key) where closed_at is null;
comment on table incidents is 'A problem that needs a person|by age|90 days after closing';

-- Tenant isolation -----------------------------------------------------------------------------------------------------
-- The API's code already asks for one branch's rows. This makes the database agree: with app.branch_id set for a
-- request from a shop, another shop's rows don't exist. Staff tools and jobs use a role that may see everything.

create role kiosk_shop nologin;
create role kiosk_api nologin;
grant usage on schema public to kiosk_shop, kiosk_api;
grant select, insert, update, delete on all tables in schema public to kiosk_api;
grant usage on all sequences in schema public to kiosk_api, kiosk_shop;
grant select, insert, update on products, inventory, counter_sales to kiosk_shop;
-- a shop moves an order along; its amounts and commission are out of reach
grant select, update (status) on orders to kiosk_shop;
grant select on business_settlements, order_items, business_branches, categories, order_status_transitions to kiosk_shop;
grant insert on inventory_movements, order_status_history to kiosk_shop;
-- history can't be changed even without its triggers
revoke update, delete, truncate on ledger_transactions, ledger_entries, audit_logs, system_settings, commission_rules,
  customer_credit_moves, loyalty_moves, inventory_movements, order_status_history, payment_attempts,
  delivery_assignments from kiosk_api;

create function current_branch() returns uuid language sql stable as
  $$ select nullif(current_setting('app.branch_id', true), '')::uuid $$;

do $$
declare t text;
begin
  foreach t in array array['orders', 'products', 'counter_sales', 'business_settlements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_branch on %I to kiosk_shop using (branch_id = current_branch()) with check (branch_id = current_branch())', t);
    execute format('create policy whole_platform on %I to kiosk_api using (true) with check (true)', t);
  end loop;
end $$;
alter table inventory enable row level security;
create policy own_branch on inventory to kiosk_shop
  using (exists (select 1 from products p where p.id = product_id and p.branch_id = current_branch()));
create policy whole_platform on inventory to kiosk_api using (true) with check (true);
alter table order_items enable row level security;
create policy own_branch on order_items to kiosk_shop
  using (exists (select 1 from orders o where o.id = order_id and o.branch_id = current_branch()));
create policy whole_platform on order_items to kiosk_api using (true) with check (true);

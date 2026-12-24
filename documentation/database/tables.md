# The relational design, table by table

Written by [`generate.mjs`](generate.mjs) from a PostgreSQL 16 database with [`target-schema.sql`](target-schema.sql) loaded.
Don’t edit it by hand. **KIOSK doesn’t use these tables today**: [collections.md](collections.md) is what runs.

92 tables. `money_amount` is a `bigint` that can’t be negative. Keys are UUIDs, except for short names people choose and
for rows that are only ever added, which count up.

| List                   | Values                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `account_kind`         | `asset` `liability` `equity` `revenue` `expense`                                                                      |
| `delivery_mode`        | `kiosk_rider` `own_staff` `pickup`                                                                                    |
| `drop_status`          | `waiting` `delivered` `failed` `cancelled`                                                                            |
| `order_payment_status` | `unpaid` `processing` `paid` `failed` `refunded`                                                                      |
| `order_status`         | `pending` `accepted` `preparing` `ready` `rider_assigned` `picked_up` `on_the_way` `delivered` `cancelled` `rejected` |
| `payment_status`       | `pending` `confirmed` `failed` `expired`                                                                              |
| `payout_status`        | `waiting` `sending` `unknown` `failed` `paid` `cancelled`                                                             |
| `review_status`        | `pending` `approved` `rejected`                                                                                       |
| `trip_status`          | `offered` `accepted` `picked_up` `completed` `cancelled`                                                              |
| `vehicle_type`         | `motorbike` `bicycle` `tuktuk` `car` `van`                                                                            |

## Places

### countries

A market: its money, clock, phone numbers and whether it is open.

Key: `code`. Removed: closed, never deleted. Kept: for ever.

| Column          | Type          |                   |
| --------------- | ------------- | ----------------- |
| `code`          | country_code  |                   |
| `name`          | text          |                   |
| `currency`      | currency_code |                   |
| `minor_units`   | smallint      |                   |
| `time_zone`     | text          |                   |
| `phone_prefix`  | text          |                   |
| `phone_pattern` | text          |                   |
| `is_open`       | boolean       | starts as `false` |
| `opened_at`     | timestamptz   | optional          |
| `opened_by`     | uuid          | optional          |

Can’t repeat:

- `(code, currency)`

Must be true:

- `((minor_units = ANY (ARRAY[1, 100])))`

### country_checks

Who signed for each thing that must be right before a country opens.

Key: `country, check_name`. Removed: replaced when signed again; the audit log keeps the old one. Kept: for ever.

| Column       | Type         |                   |
| ------------ | ------------ | ----------------- |
| `country`    | country_code |                   |
| `check_name` | text         |                   |
| `note`       | text         |                   |
| `signed_by`  | uuid         |                   |
| `signed_at`  | timestamptz  | starts as `now()` |

Points to:

- `(country) REFERENCES countries(code)`

Must be true:

- `((check_name = ANY (ARRAY['payments'::text, 'legal'::text, 'operations'::text, 'currency'::text])))`

### regions

County, region or state.

Key: `id`. Removed: never while used. Kept: for ever.

| Column    | Type         |                               |
| --------- | ------------ | ----------------------------- |
| `id`      | uuid         | starts as `gen_random_uuid()` |
| `country` | country_code |                               |
| `name`    | text         |                               |

Points to:

- `(country) REFERENCES countries(code)`

Can’t repeat:

- `(country, name)`
- `(id, country)`

### cities

City or town.

Key: `id`. Removed: never while used. Kept: for ever.

| Column      | Type         |                               |
| ----------- | ------------ | ----------------------------- |
| `id`        | uuid         | starts as `gen_random_uuid()` |
| `region_id` | uuid         |                               |
| `country`   | country_code |                               |
| `name`      | text         |                               |

Points to:

- `(region_id, country) REFERENCES regions(id, country)`

Can’t repeat:

- `(id, country)`
- `(region_id, name)`

### neighbourhoods

Estate or neighbourhood people name in an address.

Key: `id`. Removed: switched off. Kept: for ever.

| Column    | Type                  |                               |
| --------- | --------------------- | ----------------------------- |
| `id`      | uuid                  | starts as `gen_random_uuid()` |
| `city_id` | uuid                  |                               |
| `country` | country_code          |                               |
| `name`    | text                  |                               |
| `centre`  | geography(Point,4326) |                               |
| `active`  | boolean               | starts as `true`              |

Points to:

- `(city_id, country) REFERENCES cities(id, country)`

Can’t repeat:

- `(city_id, name)`
- `(id, country)`

Indexes:

- `gist (centre)`

### delivery_zones

The area KIOSK delivers to, drawn on the map.

Key: `id`. Removed: switched off. Kept: for ever.

| Column             | Type                    |                               |
| ------------------ | ----------------------- | ----------------------------- |
| `id`               | uuid                    | starts as `gen_random_uuid()` |
| `neighbourhood_id` | uuid                    |                               |
| `country`          | country_code            |                               |
| `area`             | geography(Polygon,4326) |                               |
| `flat_fee`         | money_amount            |                               |
| `active`           | boolean                 | starts as `true`              |
| `updated_at`       | timestamptz             | starts as `now()`             |

Points to:

- `(neighbourhood_id, country) REFERENCES neighbourhoods(id, country)`

Can’t repeat:

- `(neighbourhood_id)`

Indexes:

- `gist (area) WHERE active`

## People and access

### users

A person, known by their phone number.

Key: `id`. Removed: soft: name, phone and email go at once, the row stays so orders still add up. Kept: personal data 30 days after deletion.

| Column                  | Type         |                               |
| ----------------------- | ------------ | ----------------------------- |
| `id`                    | uuid         | starts as `gen_random_uuid()` |
| `country`               | country_code |                               |
| `phone`                 | e164         | optional                      |
| `name`                  | text         | starts as `''::text`          |
| `email`                 | citext       | optional                      |
| `language`              | text         | starts as `'en'::text`        |
| `created_at`            | timestamptz  | starts as `now()`             |
| `updated_at`            | timestamptz  | starts as `now()`             |
| `deletion_requested_at` | timestamptz  | optional                      |
| `purge_after`           | timestamptz  | optional                      |
| `purged_at`             | timestamptz  | optional                      |

Points to:

- `(country) REFERENCES countries(code)`

Can’t repeat:

- `(id, country)`
- `(phone) WHERE (phone IS NOT NULL)`

Must be true:

- `(((phone IS NULL) = (deletion_requested_at IS NOT NULL)))`

Indexes:

- `btree (purge_after) WHERE (purged_at IS NULL)`

### user_sessions

One signed-in app on one phone. Only hashes of its keys.

Key: `id`. Removed: deleted on sign-out or account deletion. Kept: 30 days.

| Column              | Type        |                               |
| ------------------- | ----------- | ----------------------------- |
| `id`                | uuid        | starts as `gen_random_uuid()` |
| `user_id`           | uuid        |                               |
| `app`               | text        | optional                      |
| `access_hash`       | key_hash    |                               |
| `access_expires_at` | timestamptz |                               |
| `refresh_hash`      | key_hash    |                               |
| `parent_hash`       | key_hash    | optional                      |
| `refresh_used`      | boolean     | starts as `false`             |
| `push_token`        | text        | optional                      |
| `device`            | text        | optional                      |
| `expires_at`        | timestamptz |                               |
| `created_at`        | timestamptz | starts as `now()`             |

Points to:

- `(user_id) REFERENCES users(id) ON DELETE CASCADE`

Can’t repeat:

- `(access_hash)`
- `(refresh_hash)`

Must be true:

- `((app = ANY (ARRAY['customer'::text, 'business'::text, 'rider'::text])))`

Indexes:

- `btree (expires_at)`
- `btree (parent_hash) WHERE (parent_hash IS NOT NULL)`
- `btree (user_id)`

### spent_refresh_keys

Old refresh keys. One coming back means it was copied, and ends the session.

Key: `key_hash`. Removed: with the session. Kept: 30 days.

| Column       | Type        |                   |
| ------------ | ----------- | ----------------- |
| `key_hash`   | key_hash    |                   |
| `session_id` | uuid        |                   |
| `spent_at`   | timestamptz | starts as `now()` |

Points to:

- `(session_id) REFERENCES user_sessions(id) ON DELETE CASCADE`

Indexes:

- `btree (session_id)`

### otp_codes

The sign-in code waiting for a number.

Key: `phone`. Removed: deleted when used. Kept: 5 minutes.

| Column         | Type        |               |
| -------------- | ----------- | ------------- |
| `phone`        | e164        |               |
| `code_hash`    | key_hash    |               |
| `attempts`     | smallint    | starts as `0` |
| `last_sent_at` | timestamptz |               |
| `expires_at`   | timestamptz |               |

Must be true:

- `((attempts <= 5))`

### sign_in_events

What happened when people signed in, as keyed hashes, to spot abuse.

Key: `id`. Removed: by age. Kept: 7 days, or 90 for a success.

| Column        | Type        |                   |
| ------------- | ----------- | ----------------- |
| `id`          | bigint      | counts up         |
| `kind`        | text        |                   |
| `phone_hash`  | key_hash    |                   |
| `device_hash` | key_hash    | optional          |
| `ip_hash`     | key_hash    |                   |
| `reason`      | text        | optional          |
| `at`          | timestamptz | starts as `now()` |
| `expires_at`  | timestamptz |                   |

Must be true:

- `((kind = ANY (ARRAY['sent'::text, 'verified'::text, 'wrong_code'::text, 'refused'::text])))`

Indexes:

- `btree (device_hash, at DESC) WHERE (device_hash IS NOT NULL)`
- `btree (ip_hash, at DESC)`
- `btree (phone_hash, at DESC)`

### user_roles

Which apps a person may use, and who approved it.

Key: `user_id, role`. Removed: deleted with the account. Kept: while the account exists.

| Column       | Type          |          |
| ------------ | ------------- | -------- |
| `user_id`    | uuid          |          |
| `role`       | text          |          |
| `status`     | review_status |          |
| `decided_by` | uuid          | optional |
| `decided_at` | timestamptz   | optional |
| `note`       | text          | optional |

Points to:

- `(decided_by) REFERENCES admin_users(id)`
- `(role) REFERENCES roles(key)`
- `(user_id) REFERENCES users(id) ON DELETE CASCADE`

Must be true:

- `(((role = 'customer'::text) OR (status = 'pending'::review_status) OR (decided_by IS NOT NULL)))`
- `((role = ANY (ARRAY['customer'::text, 'business'::text, 'rider'::text])))`

Indexes:

- `btree (role, status)`

### roles

Every role: app roles, a shop's staff and KIOSK's own.

Key: `key`. Removed: never. Kept: for ever.

| Column     | Type |     |
| ---------- | ---- | --- |
| `key`      | text |     |
| `audience` | text |     |
| `label`    | text |     |

Must be true:

- `((audience = ANY (ARRAY['app'::text, 'staff'::text, 'admin'::text])))`

### permissions

One thing a role may do.

Key: `key`. Removed: never. Kept: for ever.

| Column        | Type |     |
| ------------- | ---- | --- |
| `key`         | text |     |
| `description` | text |     |

### role_permissions

What each role may do.

Key: `role, permission`. Removed: with the role. Kept: for ever.

| Column       | Type |     |
| ------------ | ---- | --- |
| `role`       | text |     |
| `permission` | text |     |

Points to:

- `(permission) REFERENCES permissions(key)`
- `(role) REFERENCES roles(key)`

Indexes:

- `btree (permission)`

### admin_users

KIOSK staff.

Key: `id`. Removed: switched off, so the audit log still names them. Kept: for ever.

| Column                  | Type        |                               |
| ----------------------- | ----------- | ----------------------------- |
| `id`                    | uuid        | starts as `gen_random_uuid()` |
| `email`                 | citext      |                               |
| `name`                  | text        |                               |
| `password_hash`         | text        |                               |
| `totp_secret_encrypted` | text        |                               |
| `last_totp_step`        | bigint      | starts as `0`                 |
| `failed_attempts`       | smallint    | starts as `0`                 |
| `locked_until`          | timestamptz | optional                      |
| `active`                | boolean     | starts as `true`              |
| `created_at`            | timestamptz | starts as `now()`             |

Can’t repeat:

- `(email)`

### admin_sessions

A signed-in member of staff.

Key: `id`. Removed: deleted on sign-out. Kept: 8 hours.

| Column          | Type        |                               |
| --------------- | ----------- | ----------------------------- |
| `id`            | uuid        | starts as `gen_random_uuid()` |
| `admin_user_id` | uuid        |                               |
| `token_hash`    | key_hash    |                               |
| `expires_at`    | timestamptz |                               |

Points to:

- `(admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE`

Can’t repeat:

- `(token_hash)`

Indexes:

- `btree (admin_user_id)`

### admin_user_roles

What a member of staff is, in each country they work in.

Key: `admin_user_id, country`. Removed: deleted, and audited. Kept: while employed.

| Column          | Type         |     |
| --------------- | ------------ | --- |
| `admin_user_id` | uuid         |     |
| `country`       | country_code |     |
| `role`          | text         |     |

Points to:

- `(admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE`
- `(country) REFERENCES countries(code)`
- `(role) REFERENCES roles(key)`

Indexes:

- `btree (role)`

### uploads

A file someone was allowed to send. The file itself is in the bucket.

Key: `key`. Removed: deleted with the file. Kept: with what it is attached to.

| Column         | Type        |                   |
| -------------- | ----------- | ----------------- |
| `key`          | text        |                   |
| `owner_id`     | uuid        |                   |
| `purpose`      | text        |                   |
| `content_type` | text        |                   |
| `size_bytes`   | integer     |                   |
| `attached`     | boolean     | starts as `false` |
| `created_at`   | timestamptz | starts as `now()` |

Points to:

- `(owner_id) REFERENCES users(id)`

Must be true:

- `((purpose = ANY (ARRAY['document'::text, 'product'::text, 'proof'::text])))`
- `((size_bytes > 0))`

Indexes:

- `btree (owner_id)`

## Customers and rewards

### customers

What only a customer has. credit is a running total of customer_credit_moves.

Key: `user_id`. Removed: with the person. Kept: 30 days after deletion.

| Column          | Type         |                   |
| --------------- | ------------ | ----------------- |
| `user_id`       | uuid         |                   |
| `country`       | country_code |                   |
| `referral_code` | text         | optional          |
| `credit`        | money_amount | starts as `0`     |
| `created_at`    | timestamptz  | starts as `now()` |

Points to:

- `(user_id, country) REFERENCES users(id, country)`

Can’t repeat:

- `(referral_code)`
- `(user_id, country)`

### customer_preferences

What they want to hear about.

Key: `customer_id`. Removed: deleted with the account. Kept: while the account exists.

| Column        | Type        |                   |
| ------------- | ----------- | ----------------- |
| `customer_id` | uuid        |                   |
| `push_orders` | boolean     | starts as `true`  |
| `push_offers` | boolean     | starts as `false` |
| `updated_at`  | timestamptz | starts as `now()` |

Points to:

- `(customer_id) REFERENCES customers(user_id) ON DELETE CASCADE`

### customer_addresses

Where someone wants things brought. Only a neighbourhood and a landmark are needed.

Key: `id`. Removed: deleted; orders keep their own copy. Kept: while the account exists.

| Column             | Type                  |                               |
| ------------------ | --------------------- | ----------------------------- |
| `id`               | uuid                  | starts as `gen_random_uuid()` |
| `customer_id`      | uuid                  |                               |
| `country`          | country_code          |                               |
| `neighbourhood_id` | uuid                  |                               |
| `label`            | text                  |                               |
| `street`           | text                  | optional                      |
| `building`         | text                  | optional                      |
| `house`            | text                  | optional                      |
| `landmark`         | text                  |                               |
| `directions`       | text                  | optional                      |
| `contact_phone`    | e164                  | optional                      |
| `location`         | geography(Point,4326) | optional                      |
| `created_at`       | timestamptz           | starts as `now()`             |

Points to:

- `(customer_id, country) REFERENCES customers(user_id, country) ON DELETE CASCADE`
- `(neighbourhood_id, country) REFERENCES neighbourhoods(id, country)`

Must be true:

- `((length(landmark) >= 3))`

Indexes:

- `btree (customer_id)`

### customer_favourites

Shops someone has saved.

Key: `customer_id, branch_id`. Removed: deleted. Kept: while the account exists.

| Column        | Type        |                   |
| ------------- | ----------- | ----------------- |
| `customer_id` | uuid        |                   |
| `branch_id`   | uuid        |                   |
| `created_at`  | timestamptz | starts as `now()` |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(customer_id) REFERENCES customers(user_id) ON DELETE CASCADE`

Indexes:

- `btree (branch_id)`

### customer_credit_moves

Every change to KIOSK credit.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column            | Type        |                               |
| ----------------- | ----------- | ----------------------------- |
| `id`              | uuid        | starts as `gen_random_uuid()` |
| `idempotency_key` | text        |                               |
| `customer_id`     | uuid        |                               |
| `change`          | bigint      |                               |
| `kind`            | text        |                               |
| `order_id`        | uuid        | optional                      |
| `at`              | timestamptz | starts as `now()`             |

Points to:

- `(customer_id) REFERENCES customers(user_id)`
- `(order_id) REFERENCES orders(id)`

Can’t repeat:

- `(idempotency_key)`

Must be true:

- `((change <> 0))`
- `((kind = ANY (ARRAY['referral'::text, 'loyalty'::text, 'order'::text, 'returned'::text, 'goodwill'::text])))`

Indexes:

- `btree (customer_id, at DESC)`
- `btree (order_id)`

### loyalty_lots

Points from one order, used oldest first.

Key: `id`. Removed: never. Kept: 2 years after they expire.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `customer_id` | uuid        |                               |
| `order_id`    | uuid        |                               |
| `earned`      | integer     |                               |
| `remaining`   | integer     |                               |
| `expires_at`  | timestamptz |                               |

Points to:

- `(customer_id) REFERENCES customers(user_id)`
- `(order_id) REFERENCES orders(id)`

Can’t repeat:

- `(order_id)`

Must be true:

- `(((remaining >= 0) AND (remaining <= earned)))`
- `((earned > 0))`

Indexes:

- `btree (customer_id, expires_at) WHERE (remaining > 0)`

### loyalty_moves

Every change to points.

Key: `id`. Removed: never. Kept: 2 years. **The database refuses any change or deletion.**

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `customer_id` | uuid        |                               |
| `change`      | integer     |                               |
| `kind`        | text        |                               |
| `order_id`    | uuid        | optional                      |
| `at`          | timestamptz | starts as `now()`             |

Points to:

- `(customer_id) REFERENCES customers(user_id)`
- `(order_id) REFERENCES orders(id)`

Must be true:

- `((change <> 0))`
- `((kind = ANY (ARRAY['earned'::text, 'redeemed'::text, 'expired'::text, 'refunded'::text])))`

Indexes:

- `btree (customer_id, at DESC)`
- `btree (order_id)`

### referrals

Who invited whom. One for each phone, ever.

Key: `id`. Removed: never. Kept: 7 years.

| Column              | Type        |                               |
| ------------------- | ----------- | ----------------------------- |
| `id`                | uuid        | starts as `gen_random_uuid()` |
| `referrer_id`       | uuid        |                               |
| `friend_id`         | uuid        |                               |
| `friend_phone_hash` | key_hash    |                               |
| `status`            | text        | starts as `'waiting'::text`   |
| `reason`            | text        | optional                      |
| `order_id`          | uuid        | optional                      |
| `rewarded_at`       | timestamptz | optional                      |

Points to:

- `(friend_id) REFERENCES customers(user_id)`
- `(order_id) REFERENCES orders(id)`
- `(referrer_id) REFERENCES customers(user_id)`

Can’t repeat:

- `(friend_id)`
- `(friend_phone_hash)`

Must be true:

- `((referrer_id <> friend_id))`
- `((status = ANY (ARRAY['waiting'::text, 'rewarded'::text, 'held'::text, 'refused'::text])))`

Indexes:

- `btree (order_id)`
- `btree (referrer_id)`

## Businesses

### businesses

Who KIOSK has an agreement with, and pays.

Key: `id`. Removed: never; its branches close. Kept: 7 years after the last order.

| Column       | Type         |                               |
| ------------ | ------------ | ----------------------------- |
| `id`         | uuid         | starts as `gen_random_uuid()` |
| `country`    | country_code |                               |
| `legal_name` | text         |                               |
| `tax_number` | text         |                               |
| `category`   | text         |                               |
| `is_review`  | boolean      | starts as `false`             |
| `created_at` | timestamptz  | starts as `now()`             |

Points to:

- `(category) REFERENCES categories(key)`
- `(country) REFERENCES countries(code)`

Can’t repeat:

- `(id, country)`

Indexes:

- `btree (country, category)`

### business_branches

One place that sells: its own stock, staff, hours and approval.

Key: `id`. Removed: suspended, never deleted. Kept: 7 years after the last order.

| Column             | Type                  |                               |
| ------------------ | --------------------- | ----------------------------- |
| `id`               | uuid                  | starts as `gen_random_uuid()` |
| `business_id`      | uuid                  |                               |
| `country`          | country_code          |                               |
| `neighbourhood_id` | uuid                  |                               |
| `name`             | text                  |                               |
| `landmark`         | text                  |                               |
| `phone`            | e164                  | optional                      |
| `location`         | geography(Point,4326) | optional                      |
| `cover_key`        | text                  | optional                      |
| `opens_at`         | time                  |                               |
| `closes_at`        | time                  |                               |
| `is_taking_orders` | boolean               | starts as `false`             |
| `minimum_order`    | money_amount          | starts as `0`                 |
| `delivery_modes`   | delivery_mode[]       |                               |
| `status`           | text                  | starts as `'pending'::text`   |
| `payouts_on_hold`  | boolean               | starts as `false`             |
| `rating_sum`       | integer               | starts as `0`                 |
| `rating_count`     | integer               | starts as `0`                 |
| `created_at`       | timestamptz           | starts as `now()`             |
| `updated_at`       | timestamptz           | starts as `now()`             |

Points to:

- `(business_id, country) REFERENCES businesses(id, country)`
- `(neighbourhood_id, country) REFERENCES neighbourhoods(id, country)`

Can’t repeat:

- `(id, country)`

Must be true:

- `((cardinality(delivery_modes) > 0))`
- `((status = ANY (ARRAY['pending'::text, 'active'::text, 'suspended'::text])))`

Indexes:

- `btree (business_id)`
- `btree (country, neighbourhood_id) WHERE (status = 'active'::text)`
- `gin (name gin_trgm_ops)`
- `gist (location) WHERE (status = 'active'::text)`

### business_staff

Who works in a branch, and as what.

Key: `branch_id, user_id`. Removed: switched off, so old sales still name them. Kept: with the branch.

| Column       | Type        |                   |
| ------------ | ----------- | ----------------- |
| `branch_id`  | uuid        |                   |
| `user_id`    | uuid        |                   |
| `role`       | text        |                   |
| `active`     | boolean     | starts as `true`  |
| `created_at` | timestamptz | starts as `now()` |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(role) REFERENCES roles(key)`
- `(user_id) REFERENCES users(id)`

Indexes:

- `btree (role)`
- `btree (user_id) WHERE active`

### business_documents

Identity and permits. The files are private.

Key: `id`. Removed: deleted 30 days after the account. Kept: while trading.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `business_id` | uuid        |                               |
| `kind`        | text        |                               |
| `file_key`    | text        |                               |
| `verified_by` | uuid        | optional                      |
| `verified_at` | timestamptz | optional                      |
| `expires_on`  | date        | optional                      |
| `created_at`  | timestamptz | starts as `now()`             |

Points to:

- `(business_id) REFERENCES businesses(id)`
- `(file_key) REFERENCES uploads(key)`
- `(verified_by) REFERENCES admin_users(id)`

Must be true:

- `((kind = ANY (ARRAY['national_id'::text, 'business_permit'::text, 'shop_front'::text, 'pharmacy_licence'::text])))`

Indexes:

- `btree (business_id)`
- `btree (expires_on) WHERE (expires_on IS NOT NULL)`
- `btree (file_key)`

### business_verifications

Each application, and who decided it.

Key: `id`. Removed: never. Kept: 7 years.

| Column         | Type          |                                      |
| -------------- | ------------- | ------------------------------------ |
| `id`           | uuid          | starts as `gen_random_uuid()`        |
| `branch_id`    | uuid          |                                      |
| `status`       | review_status | starts as `'pending'::review_status` |
| `submitted_by` | uuid          |                                      |
| `submitted_at` | timestamptz   | starts as `now()`                    |
| `decided_by`   | uuid          | optional                             |
| `decided_at`   | timestamptz   | optional                             |
| `note`         | text          | optional                             |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(decided_by) REFERENCES admin_users(id)`
- `(submitted_by) REFERENCES users(id)`

Must be true:

- `(((status = 'pending'::review_status) = (decided_by IS NULL)))`

Indexes:

- `btree (branch_id)`
- `btree (submitted_at) WHERE (status = 'pending'::review_status)`

### business_payout_accounts

Where a business is paid. A change adds a row, so every old payout can be explained.

Key: `id`. Removed: ended, never deleted. Kept: 7 years.

| Column              | Type        |                               |
| ------------------- | ----------- | ----------------------------- |
| `id`                | uuid        | starts as `gen_random_uuid()` |
| `business_id`       | uuid        |                               |
| `kind`              | text        |                               |
| `destination`       | text        |                               |
| `account_reference` | text        | optional                      |
| `set_by`            | uuid        |                               |
| `valid_from`        | timestamptz | starts as `now()`             |
| `valid_to`          | timestamptz | optional                      |

Points to:

- `(business_id) REFERENCES businesses(id)`
- `(set_by) REFERENCES admin_users(id)`

Can’t repeat:

- `(business_id) WHERE (valid_to IS NULL)`

Must be true:

- `(((valid_to IS NULL) OR (valid_to > valid_from)))`
- `((kind = ANY (ARRAY['till'::text, 'paybill'::text, 'mobile_money'::text, 'bank'::text])))`

### business_subscriptions

The plan a business is on. Off at launch.

Key: `business_id`. Removed: ended. Kept: 7 years.

| Column        | Type         |                            |
| ------------- | ------------ | -------------------------- |
| `business_id` | uuid         |                            |
| `plan`        | text         | starts as `'free'::text`   |
| `price`       | money_amount | starts as `0`              |
| `renews_at`   | timestamptz  | optional                   |
| `status`      | text         | starts as `'active'::text` |

Points to:

- `(business_id) REFERENCES businesses(id)`

Must be true:

- `((status = ANY (ARRAY['active'::text, 'cancelling'::text])))`

### ad_campaigns

A paid placement. Off at launch.

Key: `id`. Removed: stopped. Kept: 7 years.

| Column        | Type         |                               |
| ------------- | ------------ | ----------------------------- |
| `id`          | uuid         | starts as `gen_random_uuid()` |
| `branch_id`   | uuid         |                               |
| `product_id`  | uuid         | optional                      |
| `placement`   | text         |                               |
| `title`       | text         |                               |
| `budget`      | money_amount |                               |
| `status`      | text         | starts as `'review'::text`    |
| `starts_at`   | timestamptz  |                               |
| `ends_at`     | timestamptz  |                               |
| `impressions` | integer      | starts as `0`                 |
| `clicks`      | integer      | starts as `0`                 |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(product_id) REFERENCES products(id)`

Must be true:

- `(((budget)::bigint > 0))`
- `((ends_at > starts_at))`
- `((status = ANY (ARRAY['review'::text, 'approved'::text, 'refused'::text, 'stopped'::text])))`

Indexes:

- `btree (branch_id)`
- `btree (product_id)`
- `btree (placement, starts_at, ends_at) WHERE (status = 'approved'::text)`

## Things for sale

### categories

Every kind of business KIOSK knows.

Key: `key`. Removed: never. Kept: for ever.

| Column          | Type    |                   |
| --------------- | ------- | ----------------- |
| `key`           | text    |                   |
| `label`         | text    |                   |
| `needs_licence` | boolean | starts as `false` |

### country_categories

Which categories a country shows, in order.

Key: `country, category`. Removed: switched off. Kept: for ever.

| Column     | Type         |                  |
| ---------- | ------------ | ---------------- |
| `country`  | country_code |                  |
| `category` | text         |                  |
| `shown`    | boolean      | starts as `true` |
| `position` | smallint     |                  |

Points to:

- `(category) REFERENCES categories(key)`
- `(country) REFERENCES countries(code)`

Indexes:

- `btree (category)`

### products

Something a branch sells.

Key: `id`. Removed: soft: old orders still point to it. Kept: 7 years after the last order. **Rows of other shops are hidden by the database.**

| Column               | Type         |                               |
| -------------------- | ------------ | ----------------------------- |
| `id`                 | uuid         | starts as `gen_random_uuid()` |
| `branch_id`          | uuid         |                               |
| `name`               | text         |                               |
| `description`        | text         | starts as `''::text`          |
| `section`            | text         |                               |
| `price`              | money_amount |                               |
| `was_price`          | money_amount | optional                      |
| `available`          | boolean      | starts as `true`              |
| `blocked`            | boolean      | starts as `false`             |
| `needs_prescription` | boolean      | starts as `false`             |
| `adults_only`        | boolean      | starts as `false`             |
| `created_at`         | timestamptz  | starts as `now()`             |
| `updated_at`         | timestamptz  | starts as `now()`             |
| `deleted_at`         | timestamptz  | optional                      |

Points to:

- `(branch_id) REFERENCES business_branches(id)`

Can’t repeat:

- `(id, branch_id)`

Must be true:

- `(((was_price IS NULL) OR ((was_price)::bigint > (price)::bigint)))`

Indexes:

- `btree (branch_id, section, name) WHERE (deleted_at IS NULL)`
- `gin (name gin_trgm_ops) WHERE ((deleted_at IS NULL) AND available)`

### product_variants

Sizes, which replace the price, and extras, which add to it.

Key: `id`. Removed: deleted; orders keep their own copy. Kept: with the product.

| Column       | Type         |                               |
| ------------ | ------------ | ----------------------------- |
| `id`         | uuid         | starts as `gen_random_uuid()` |
| `product_id` | uuid         |                               |
| `kind`       | text         | starts as `'variant'::text`   |
| `label`      | text         |                               |
| `price`      | money_amount |                               |
| `position`   | smallint     | starts as `0`                 |

Points to:

- `(product_id) REFERENCES products(id) ON DELETE CASCADE`

Can’t repeat:

- `(product_id, kind, label)`

Must be true:

- `((kind = ANY (ARRAY['variant'::text, 'addon'::text])))`

### product_images

Photos, in order. Three sizes of each are in the bucket.

Key: `product_id, position`. Removed: deleted with the files. Kept: with the product.

| Column       | Type     |     |
| ------------ | -------- | --- |
| `product_id` | uuid     |     |
| `position`   | smallint |     |
| `file_key`   | text     |     |

Points to:

- `(file_key) REFERENCES uploads(key)`
- `(product_id) REFERENCES products(id) ON DELETE CASCADE`

Indexes:

- `btree (file_key)`

### product_attributes

Facts some categories need: brand, voltage, active ingredient, cylinder size.

Key: `product_id, key`. Removed: deleted. Kept: with the product.

| Column       | Type |     |
| ------------ | ---- | --- |
| `product_id` | uuid |     |
| `key`        | text |     |
| `value`      | text |     |

Points to:

- `(product_id) REFERENCES products(id) ON DELETE CASCADE`

Indexes:

- `btree (key, value)`

### inventory

How many there are. Held when an order is placed. The database refuses to go below zero.

Key: `product_id`. Removed: with the product. Kept: with the product. **Rows of other shops are hidden by the database.**

| Column       | Type        |                   |
| ------------ | ----------- | ----------------- |
| `product_id` | uuid        |                   |
| `on_hand`    | integer     |                   |
| `low_at`     | integer     | starts as `0`     |
| `updated_at` | timestamptz | starts as `now()` |

Points to:

- `(product_id) REFERENCES products(id)`

Must be true:

- `((low_at >= 0))`
- `((on_hand >= 0))`

### inventory_movements

Every change to stock, and why.

Key: `id`. Removed: never. Kept: 2 years. **The database refuses any change or deletion.**

| Column       | Type        |                               |
| ------------ | ----------- | ----------------------------- |
| `id`         | uuid        | starts as `gen_random_uuid()` |
| `product_id` | uuid        |                               |
| `change`     | integer     |                               |
| `balance`    | integer     |                               |
| `reason`     | text        |                               |
| `order_id`   | uuid        | optional                      |
| `by_user`    | uuid        | optional                      |
| `at`         | timestamptz | starts as `now()`             |

Points to:

- `(by_user) REFERENCES users(id)`
- `(order_id) REFERENCES orders(id)`
- `(product_id) REFERENCES products(id)`

Must be true:

- `((balance >= 0))`
- `((change <> 0))`
- `((reason = ANY (ARRAY['restock'::text, 'adjustment'::text, 'damaged'::text, 'return'::text, 'order'::text, 'counter'::text])))`

Indexes:

- `btree (by_user)`
- `btree (order_id)`
- `btree (product_id, at DESC)`

### product_reports

A customer says a listing is wrong.

Key: `product_id, user_id`. Removed: with the account. Kept: while the account exists.

| Column       | Type        |                   |
| ------------ | ----------- | ----------------- |
| `product_id` | uuid        |                   |
| `user_id`    | uuid        |                   |
| `reason`     | text        |                   |
| `at`         | timestamptz | starts as `now()` |

Points to:

- `(product_id) REFERENCES products(id)`
- `(user_id) REFERENCES users(id) ON DELETE CASCADE`

Indexes:

- `btree (user_id)`

## Baskets and offers

### carts

A basket kept on the server, so it follows someone to another phone or is shared by a group. The app's own copy still works offline.

Key: `id`. Removed: deleted when ordered. Kept: 30 days, or 1 for a group.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `customer_id` | uuid        |                               |
| `branch_id`   | uuid        |                               |
| `share_code`  | text        | optional                      |
| `updated_at`  | timestamptz | starts as `now()`             |
| `expires_at`  | timestamptz |                               |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(customer_id) REFERENCES customers(user_id) ON DELETE CASCADE`

Can’t repeat:

- `(customer_id, branch_id)`
- `(share_code)`

Indexes:

- `btree (branch_id)`
- `btree (expires_at)`

### cart_items

What is in a basket. It has no prices: those are worked out when asked.

Key: `id`. Removed: with the basket. Kept: with the basket.

| Column       | Type     |                               |
| ------------ | -------- | ----------------------------- |
| `id`         | uuid     | starts as `gen_random_uuid()` |
| `cart_id`    | uuid     |                               |
| `added_by`   | uuid     |                               |
| `product_id` | uuid     |                               |
| `variant_id` | uuid     | optional                      |
| `addon_ids`  | uuid[]   | starts as `'{}'::uuid[]`      |
| `quantity`   | smallint |                               |
| `note`       | text     | optional                      |

Points to:

- `(added_by) REFERENCES users(id) ON DELETE CASCADE`
- `(cart_id) REFERENCES carts(id) ON DELETE CASCADE`
- `(product_id) REFERENCES products(id) ON DELETE CASCADE`
- `(variant_id) REFERENCES product_variants(id) ON DELETE CASCADE`

Must be true:

- `(((quantity >= 1) AND (quantity <= 99)))`

Indexes:

- `btree (added_by)`
- `btree (cart_id)`
- `btree (product_id)`
- `btree (variant_id)`

### saved_carts

A list to buy again, such as "Monthly shopping".

Key: `id`. Removed: deleted. Kept: while the account exists.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `customer_id` | uuid        |                               |
| `branch_id`   | uuid        |                               |
| `name`        | text        |                               |
| `items`       | jsonb       |                               |
| `created_at`  | timestamptz | starts as `now()`             |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(customer_id) REFERENCES customers(user_id) ON DELETE CASCADE`

Indexes:

- `btree (branch_id)`
- `btree (customer_id)`

### promotions

An offer. Without a branch it is KIOSK's, and KIOSK pays for it.

Key: `id`. Removed: switched off. Kept: 7 years.

| Column             | Type         |                               |
| ------------------ | ------------ | ----------------------------- |
| `id`               | uuid         | starts as `gen_random_uuid()` |
| `country`          | country_code |                               |
| `branch_id`        | uuid         | optional                      |
| `name`             | text         |                               |
| `kind`             | text         |                               |
| `value`            | money_amount | starts as `0`                 |
| `minimum_spend`    | money_amount | starts as `0`                 |
| `maximum_discount` | money_amount | optional                      |
| `budget`           | money_amount | optional                      |
| `spent`            | money_amount | starts as `0`                 |
| `first_order_only` | boolean      | starts as `false`             |
| `starts_at`        | timestamptz  |                               |
| `ends_at`          | timestamptz  |                               |
| `active`           | boolean      | starts as `true`              |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(country) REFERENCES countries(code)`

Must be true:

- `((ends_at > starts_at))`
- `(((budget IS NULL) OR ((spent)::bigint <= (budget)::bigint)))`
- `(((kind <> 'percent'::text) OR (((value)::bigint >= 1) AND ((value)::bigint <= 100))))`
- `((kind = ANY (ARRAY['percent'::text, 'fixed'::text, 'bogo'::text, 'deal'::text, 'free_delivery'::text])))`

Indexes:

- `btree (branch_id) WHERE active`
- `btree (country, ends_at) WHERE active`

### promotion_products

What an offer covers. None means everything.

Key: `promotion_id, product_id`. Removed: with the offer. Kept: 7 years.

| Column         | Type |     |
| -------------- | ---- | --- |
| `promotion_id` | uuid |     |
| `product_id`   | uuid |     |

Points to:

- `(product_id) REFERENCES products(id)`
- `(promotion_id) REFERENCES promotions(id) ON DELETE CASCADE`

Indexes:

- `btree (product_id)`

### coupons

A code that opens an offer.

Key: `id`. Removed: switched off. Kept: 7 years.

| Column         | Type         |                               |
| -------------- | ------------ | ----------------------------- |
| `id`           | uuid         | starts as `gen_random_uuid()` |
| `promotion_id` | uuid         |                               |
| `country`      | country_code |                               |
| `code`         | citext       |                               |
| `maximum_uses` | integer      | optional                      |
| `per_customer` | integer      | optional                      |
| `active`       | boolean      | starts as `true`              |

Points to:

- `(country) REFERENCES countries(code)`
- `(promotion_id) REFERENCES promotions(id)`

Can’t repeat:

- `(country, code) WHERE active`

Must be true:

- `((maximum_uses > 0))`
- `((per_customer > 0))`

Indexes:

- `btree (promotion_id)`

### coupon_uses

Who used a code, as a keyed hash that outlives the account.

Key: `coupon_id, order_id`. Removed: deleted if the order is cancelled. Kept: 7 years.

| Column        | Type     |                   |
| ------------- | -------- | ----------------- |
| `coupon_id`   | uuid     |                   |
| `phone_hash`  | key_hash |                   |
| `order_id`    | uuid     |                   |
| `first_order` | boolean  | starts as `false` |

Points to:

- `(coupon_id) REFERENCES coupons(id)`
- `(order_id) REFERENCES orders(id)`

Can’t repeat:

- `(coupon_id, phone_hash) WHERE first_order`

Indexes:

- `btree (order_id)`

### commission_rules

A commission rate, from a date. The newest that fits applies.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column           | Type         |                               |
| ---------------- | ------------ | ----------------------------- |
| `id`             | uuid         | starts as `gen_random_uuid()` |
| `country`        | country_code |                               |
| `category`       | text         | optional                      |
| `business_id`    | uuid         | optional                      |
| `rate`           | percent      |                               |
| `is_promotional` | boolean      | starts as `false`             |
| `effective_from` | timestamptz  |                               |
| `effective_to`   | timestamptz  | optional                      |
| `note`           | text         | optional                      |
| `set_by`         | uuid         | optional                      |
| `created_at`     | timestamptz  | starts as `now()`             |

Points to:

- `(business_id) REFERENCES businesses(id)`
- `(category) REFERENCES categories(key)`
- `(country) REFERENCES countries(code)`
- `(set_by) REFERENCES admin_users(id)`

Must be true:

- `(((category IS NULL) OR (business_id IS NULL)))`
- `((is_promotional OR (effective_to IS NULL)))`

Indexes:

- `btree (business_id)`
- `btree (country, category, business_id, effective_from DESC)`

## Orders

### orders

An order, with its amounts and rates fixed when it was placed.

Key: `id`. Removed: never; the address and note go 30 days after the account is deleted. Kept: 7 years. **Rows of other shops are hidden by the database.**

| Column               | Type                  |                                            |
| -------------------- | --------------------- | ------------------------------------------ |
| `id`                 | uuid                  | starts as `gen_random_uuid()`              |
| `number`             | text                  |                                            |
| `country`            | country_code          |                                            |
| `currency`           | currency_code         |                                            |
| `customer_id`        | uuid                  |                                            |
| `branch_id`          | uuid                  |                                            |
| `client_key`         | uuid                  |                                            |
| `status`             | order_status          | starts as `'pending'::order_status`        |
| `payment_status`     | order_payment_status  | starts as `'unpaid'::order_payment_status` |
| `payment_method`     | text                  |                                            |
| `subtotal`           | money_amount          |                                            |
| `discount`           | money_amount          | starts as `0`                              |
| `delivery_fee`       | money_amount          | starts as `0`                              |
| `service_fee`        | money_amount          | starts as `0`                              |
| `credit_used`        | money_amount          | starts as `0`                              |
| `total`              | money_amount          |                                            |
| `commission_rate`    | percent               |                                            |
| `commission`         | money_amount          |                                            |
| `commission_rule_id` | uuid                  | optional                                   |
| `delivery_mode`      | delivery_mode         | optional                                   |
| `distance_km`        | numeric(6,2)          | optional                                   |
| `scheduled_for`      | timestamptz           | optional                                   |
| `address`            | jsonb                 | optional                                   |
| `drop_point`         | geography(Point,4326) | optional                                   |
| `instructions`       | text                  | optional                                   |
| `delivery_pin_hash`  | key_hash              |                                            |
| `is_review`          | boolean               | starts as `false`                          |
| `placed_at`          | timestamptz           | starts as `now()`                          |
| `updated_at`         | timestamptz           | starts as `now()`                          |
| `delivered_at`       | timestamptz           | optional                                   |

Points to:

- `(branch_id, country) REFERENCES business_branches(id, country)`
- `(commission_rule_id) REFERENCES commission_rules(id)`
- `(country, currency) REFERENCES countries(code, currency)`
- `(customer_id, country) REFERENCES customers(user_id, country)`

Can’t repeat:

- `(customer_id, client_key)`
- `(id, currency)`
- `(number)`

Must be true:

- `(((total)::bigint = (((((subtotal)::bigint + (delivery_fee)::bigint) + (service_fee)::bigint) - (discount)::bigint) - (credit_used)::bigint)))`
- `(((status = 'delivered'::order_status) = (delivered_at IS NOT NULL)))`

Indexes:

- `btree (branch_id, placed_at DESC)`
- `btree (customer_id, placed_at DESC)`
- `btree (country, delivered_at DESC) WHERE (delivered_at IS NOT NULL)`
- `btree (country, status, updated_at) WHERE (status <> ALL (ARRAY['delivered'::order_status, 'cancelled'::order_status, 'rejected'::order_status]))`
- `btree (commission_rule_id)`

### order_items

What was ordered, with the name and price it had then.

Key: `id`. Removed: never. Kept: 7 years. **Rows of other shops are hidden by the database.**

| Column       | Type         |                               |
| ------------ | ------------ | ----------------------------- |
| `id`         | uuid         | starts as `gen_random_uuid()` |
| `order_id`   | uuid         |                               |
| `product_id` | uuid         |                               |
| `name`       | text         |                               |
| `variant`    | text         | optional                      |
| `addons`     | jsonb        | starts as `'[]'::jsonb`       |
| `note`       | text         | optional                      |
| `quantity`   | smallint     |                               |
| `unit_price` | money_amount |                               |

Points to:

- `(order_id) REFERENCES orders(id)`
- `(product_id) REFERENCES products(id)`

Must be true:

- `((quantity > 0))`

Indexes:

- `btree (order_id)`
- `btree (product_id)`

### order_status_transitions

Every step an order may take. Anything else is refused by the database.

Key: `from_status, to_status`. Removed: never. Kept: for ever.

| Column        | Type         |     |
| ------------- | ------------ | --- |
| `from_status` | order_status |     |
| `to_status`   | order_status |     |

### order_status_history

Each step, when, and who took it.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column     | Type         |                   |
| ---------- | ------------ | ----------------- |
| `id`       | bigint       | counts up         |
| `order_id` | uuid         |                   |
| `status`   | order_status |                   |
| `actor`    | text         |                   |
| `at`       | timestamptz  | starts as `now()` |

Points to:

- `(order_id) REFERENCES orders(id)`

Indexes:

- `btree (order_id, at)`

### order_cancellations

Why an order ended without being delivered.

Key: `order_id`. Removed: never. Kept: 7 years.

| Column        | Type        |                   |
| ------------- | ----------- | ----------------- |
| `order_id`    | uuid        |                   |
| `by_whom`     | text        |                   |
| `reason`      | text        |                   |
| `fail_reason` | text        | optional          |
| `at`          | timestamptz | starts as `now()` |

Points to:

- `(order_id) REFERENCES orders(id)`

Must be true:

- `((by_whom = ANY (ARRAY['customer'::text, 'business'::text, 'rider'::text, 'staff'::text, 'system'::text])))`
- `((fail_reason = ANY (ARRAY['no_answer'::text, 'bad_address'::text, 'refused'::text, 'no_cash'::text, 'unsafe'::text])))`

### order_notes

What staff write about an order. Never shown to customers.

Key: `id`. Removed: never. Kept: 7 years.

| Column      | Type        |                               |
| ----------- | ----------- | ----------------------------- |
| `id`        | uuid        | starts as `gen_random_uuid()` |
| `order_id`  | uuid        |                               |
| `author_id` | uuid        |                               |
| `note`      | text        |                               |
| `at`        | timestamptz | starts as `now()`             |

Points to:

- `(author_id) REFERENCES admin_users(id)`
- `(order_id) REFERENCES orders(id)`

Indexes:

- `btree (author_id)`
- `btree (order_id)`

### order_promotions

Which offers an order used, and who pays for each.

Key: `order_id, promotion_id`. Removed: never. Kept: 7 years.

| Column         | Type         |          |
| -------------- | ------------ | -------- |
| `order_id`     | uuid         |          |
| `promotion_id` | uuid         |          |
| `coupon_id`    | uuid         | optional |
| `amount`       | money_amount |          |
| `funded_by`    | text         |          |

Points to:

- `(coupon_id) REFERENCES coupons(id)`
- `(order_id) REFERENCES orders(id)`
- `(promotion_id) REFERENCES promotions(id)`

Must be true:

- `((funded_by = ANY (ARRAY['business'::text, 'kiosk'::text])))`

Indexes:

- `btree (coupon_id)`
- `btree (promotion_id)`

### order_ratings

What the customer thought.

Key: `order_id`. Removed: never. Kept: 7 years.

| Column      | Type        |                   |
| ----------- | ----------- | ----------------- |
| `order_id`  | uuid        |                   |
| `branch_id` | uuid        |                   |
| `stars`     | smallint    |                   |
| `at`        | timestamptz | starts as `now()` |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(order_id) REFERENCES orders(id)`

Must be true:

- `(((stars >= 1) AND (stars <= 5)))`

Indexes:

- `btree (branch_id, at DESC)`

### order_economics

What the delivery was expected to make, and what the subsidy budget covered.

Key: `order_id`. Removed: never. Kept: 7 years.

| Column               | Type         |               |
| -------------------- | ------------ | ------------- |
| `order_id`           | uuid         |               |
| `expected_fee`       | money_amount |               |
| `expected_rider_pay` | money_amount |               |
| `expected_costs`     | money_amount |               |
| `expected_margin`    | bigint       |               |
| `subsidy_reserved`   | money_amount | starts as `0` |
| `subsidy_used`       | money_amount | optional      |
| `budget_key`         | text         | optional      |

Points to:

- `(order_id) REFERENCES orders(id)`

Must be true:

- `(((subsidy_used IS NULL) OR ((subsidy_used)::bigint <= (subsidy_reserved)::bigint)))`

### counter_sales

A sale in the shop, outside KIOSK. None of this money is KIOSK's.

Key: `id`. Removed: crossed out, never deleted. Kept: the shop's choice, at most 7 years. **Rows of other shops are hidden by the database.**

| Column       | Type         |                               |
| ------------ | ------------ | ----------------------------- |
| `id`         | uuid         | starts as `gen_random_uuid()` |
| `branch_id`  | uuid         |                               |
| `sold_by`    | uuid         |                               |
| `client_key` | uuid         |                               |
| `items`      | jsonb        |                               |
| `total`      | money_amount |                               |
| `method`     | text         |                               |
| `reference`  | text         | optional                      |
| `voided_at`  | timestamptz  | optional                      |
| `voided_by`  | uuid         | optional                      |
| `at`         | timestamptz  | starts as `now()`             |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(sold_by) REFERENCES users(id)`
- `(voided_by) REFERENCES users(id)`

Can’t repeat:

- `(branch_id, client_key)`
- `(branch_id, reference) WHERE (reference IS NOT NULL)`

Must be true:

- `(((voided_at IS NULL) = (voided_by IS NULL)))`
- `((method = ANY (ARRAY['cash'::text, 'mobile_money'::text, 'credit'::text])))`

Indexes:

- `btree (sold_by)`
- `btree (branch_id, at DESC)`

## Riders and delivery

### riders

What only a rider has. cash_in_hand is a running total the ledger is checked against.

Key: `user_id`. Removed: suspended. Kept: personal data 30 days after deletion.

| Column             | Type         |                             |
| ------------------ | ------------ | --------------------------- |
| `user_id`          | uuid         |                             |
| `country`          | country_code |                             |
| `neighbourhood_id` | uuid         |                             |
| `status`           | text         | starts as `'offline'::text` |
| `suspended`        | boolean      | starts as `false`           |
| `payouts_on_hold`  | boolean      | starts as `false`           |
| `cash_in_hand`     | money_amount | starts as `0`               |
| `emergency_name`   | text         | optional                    |
| `emergency_phone`  | e164         | optional                    |
| `rating_sum`       | integer      | starts as `0`               |
| `rating_count`     | integer      | starts as `0`               |

Points to:

- `(neighbourhood_id, country) REFERENCES neighbourhoods(id, country)`
- `(user_id, country) REFERENCES users(id, country)`

Can’t repeat:

- `(user_id, country)`

Must be true:

- `((status = ANY (ARRAY['offline'::text, 'online'::text, 'on_delivery'::text])))`

Indexes:

- `btree (country, neighbourhood_id) WHERE ((status = 'online'::text) AND (NOT suspended))`

### rider_vehicles

What they ride now, and before.

Key: `id`. Removed: switched off. Kept: 30 days after deletion.

| Column     | Type         |                               |
| ---------- | ------------ | ----------------------------- |
| `id`       | uuid         | starts as `gen_random_uuid()` |
| `rider_id` | uuid         |                               |
| `kind`     | vehicle_type |                               |
| `plate`    | text         | optional                      |
| `active`   | boolean      | starts as `true`              |

Points to:

- `(rider_id) REFERENCES riders(user_id)`

Can’t repeat:

- `(rider_id) WHERE active`

Must be true:

- `(((kind = 'bicycle'::vehicle_type) OR (plate IS NOT NULL)))`

### rider_documents

Identity, licence and insurance. The files are private.

Key: `id`. Removed: deleted 30 days after the account. Kept: while riding.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `rider_id`    | uuid        |                               |
| `kind`        | text        |                               |
| `file_key`    | text        |                               |
| `verified_by` | uuid        | optional                      |
| `verified_at` | timestamptz | optional                      |
| `expires_on`  | date        | optional                      |

Points to:

- `(file_key) REFERENCES uploads(key)`
- `(rider_id) REFERENCES riders(user_id)`
- `(verified_by) REFERENCES admin_users(id)`

Must be true:

- `((kind = ANY (ARRAY['national_id'::text, 'driving_licence'::text, 'insurance'::text])))`

Indexes:

- `btree (expires_on) WHERE (expires_on IS NOT NULL)`
- `btree (file_key)`
- `btree (rider_id)`

### rider_locations

Where a rider is now. The row exists only while they are online.

Key: `rider_id`. Removed: deleted on going offline. Kept: while online.

| Column     | Type                  |     |
| ---------- | --------------------- | --- |
| `rider_id` | uuid                  |     |
| `location` | geography(Point,4326) |     |
| `seen_at`  | timestamptz           |     |

Points to:

- `(rider_id) REFERENCES riders(user_id) ON DELETE CASCADE`

Indexes:

- `gist (location)`

### delivery_trips

One pickup and up to three deliveries. A rider has one at a time.

Key: `id`. Removed: never. Kept: 7 years.

| Column          | Type                  |                                    |
| --------------- | --------------------- | ---------------------------------- |
| `id`            | uuid                  | starts as `gen_random_uuid()`      |
| `country`       | country_code          |                                    |
| `branch_id`     | uuid                  |                                    |
| `rider_id`      | uuid                  | optional                           |
| `status`        | trip_status           | starts as `'offered'::trip_status` |
| `pickup`        | geography(Point,4326) |                                    |
| `distance_km`   | numeric(6,2)          |                                    |
| `earnings`      | money_amount          |                                    |
| `earning_lines` | jsonb                 |                                    |
| `accepted_at`   | timestamptz           | optional                           |
| `arrived_at`    | timestamptz           | optional                           |
| `picked_up_at`  | timestamptz           | optional                           |
| `finished_at`   | timestamptz           | optional                           |
| `created_at`    | timestamptz           | starts as `now()`                  |

Points to:

- `(branch_id) REFERENCES business_branches(id)`
- `(country) REFERENCES countries(code)`
- `(rider_id) REFERENCES riders(user_id)`

Can’t repeat:

- `(rider_id) WHERE (status = ANY (ARRAY['accepted'::trip_status, 'picked_up'::trip_status]))`

Must be true:

- `(((status = ANY (ARRAY['accepted'::trip_status, 'picked_up'::trip_status, 'completed'::trip_status])) = (rider_id IS NOT NULL)))`

Indexes:

- `btree (branch_id, created_at DESC)`
- `gist (pickup) WHERE (status = 'offered'::trip_status)`
- `btree (rider_id, created_at DESC)`

### deliveries

One order on a trip.

Key: `order_id`. Removed: never. Kept: 7 years.

| Column         | Type                  |                                    |
| -------------- | --------------------- | ---------------------------------- |
| `order_id`     | uuid                  |                                    |
| `trip_id`      | uuid                  |                                    |
| `position`     | smallint              |                                    |
| `drop_point`   | geography(Point,4326) |                                    |
| `collect_cash` | money_amount          | starts as `0`                      |
| `status`       | drop_status           | starts as `'waiting'::drop_status` |
| `done_at`      | timestamptz           | optional                           |

Points to:

- `(order_id) REFERENCES orders(id)`
- `(trip_id) REFERENCES delivery_trips(id)`

Can’t repeat:

- `(trip_id, "position")`

Must be true:

- `((("position" >= 1) AND ("position" <= 3)))`

### delivery_assignments

Who was offered a trip and what they did, so it isn't offered to them again.

Key: `id`. Removed: never. Kept: 2 years. **The database refuses any change or deletion.**

| Column       | Type        |                               |
| ------------ | ----------- | ----------------------------- |
| `id`         | uuid        | starts as `gen_random_uuid()` |
| `trip_id`    | uuid        |                               |
| `rider_id`   | uuid        |                               |
| `outcome`    | text        |                               |
| `reason`     | text        | optional                      |
| `decided_by` | uuid        | optional                      |
| `at`         | timestamptz | starts as `now()`             |

Points to:

- `(decided_by) REFERENCES admin_users(id)`
- `(rider_id) REFERENCES riders(user_id)`
- `(trip_id) REFERENCES delivery_trips(id)`

Must be true:

- `((outcome = ANY (ARRAY['accepted'::text, 'declined'::text, 'released'::text, 'taken_back'::text])))`

Indexes:

- `btree (rider_id, at DESC)`
- `btree (decided_by)`
- `btree (trip_id)`

### delivery_proofs

How KIOSK knows it was delivered. The PIN itself is never here.

Key: `order_id`. Removed: never. Kept: 7 years; photos 90 days.

| Column      | Type                  |                          |
| ----------- | --------------------- | ------------------------ |
| `order_id`  | uuid                  |                          |
| `kind`      | text                  |                          |
| `photo_key` | text                  | optional                 |
| `taken_at`  | geography(Point,4326) | optional                 |
| `flags`     | text[]                | starts as `'{}'::text[]` |
| `at`        | timestamptz           | starts as `now()`        |

Points to:

- `(order_id) REFERENCES orders(id)`
- `(photo_key) REFERENCES uploads(key)`

Must be true:

- `(((kind = 'photo'::text) = (photo_key IS NOT NULL)))`
- `((kind = ANY (ARRAY['pin'::text, 'photo'::text])))`

Indexes:

- `btree (photo_key)`

### location_pings

The way a rider went on one trip. Only while on it.

Key: `trip_id, at`. Removed: by age. Kept: 30 days.

| Column      | Type                  |                   |
| ----------- | --------------------- | ----------------- |
| `trip_id`   | uuid                  |                   |
| `at`        | timestamptz           |                   |
| `location`  | geography(Point,4326) |                   |
| `simulated` | boolean               | starts as `false` |

Points to:

- `(trip_id) REFERENCES delivery_trips(id) ON DELETE CASCADE`

Indexes:

- `brin (at)`

## Payments

### payments

Money asked for. Confirmed only after KIOSK asks the provider itself.

Key: `id`. Removed: never. Kept: 7 years.

| Column               | Type           |                                       |
| -------------------- | -------------- | ------------------------------------- |
| `id`                 | uuid           | starts as `gen_random_uuid()`         |
| `country`            | country_code   |                                       |
| `currency`           | currency_code  |                                       |
| `purpose`            | text           |                                       |
| `order_id`           | uuid           | optional                              |
| `rider_id`           | uuid           | optional                              |
| `amount`             | money_amount   |                                       |
| `provider`           | text           |                                       |
| `method`             | text           |                                       |
| `payer_phone`        | e164           | optional                              |
| `provider_reference` | text           |                                       |
| `provider_receipt`   | text           | optional                              |
| `status`             | payment_status | starts as `'pending'::payment_status` |
| `result_code`        | text           | optional                              |
| `verified_at`        | timestamptz    | optional                              |
| `simulated`          | boolean        | starts as `false`                     |
| `created_at`         | timestamptz    | starts as `now()`                     |
| `updated_at`         | timestamptz    | starts as `now()`                     |

Points to:

- `(country, currency) REFERENCES countries(code, currency)`
- `(order_id, currency) REFERENCES orders(id, currency)`
- `(rider_id) REFERENCES riders(user_id)`

Can’t repeat:

- `(id, currency)`
- `(provider, provider_reference)`
- `(order_id) WHERE (status = 'pending'::payment_status)`
- `(provider, provider_receipt) WHERE (provider_receipt IS NOT NULL)`

Must be true:

- `(((amount)::bigint > 0))`
- `(((purpose <> 'order'::text) OR (order_id IS NOT NULL)))`
- `(((purpose <> 'cash_in'::text) OR (rider_id IS NOT NULL)))`
- `(((status = 'confirmed'::payment_status) = (verified_at IS NOT NULL)))`
- `((provider = ANY (ARRAY['mpesa'::text, 'airtel'::text, 'mtn'::text, 'paystack'::text])))`
- `((purpose = ANY (ARRAY['order'::text, 'cash_in'::text, 'unmatched'::text])))`

Indexes:

- `btree (order_id, currency)`
- `btree (rider_id)`
- `btree (created_at) WHERE (purpose = 'unmatched'::text)`
- `btree (created_at) WHERE (status = 'pending'::payment_status)`

### payment_attempts

Every time KIOSK asked a provider something, and the answer.

Key: `id`. Removed: never. Kept: 2 years. **The database refuses any change or deletion.**

| Column       | Type        |                               |
| ------------ | ----------- | ----------------------------- |
| `id`         | uuid        | starts as `gen_random_uuid()` |
| `payment_id` | uuid        |                               |
| `kind`       | text        |                               |
| `outcome`    | text        |                               |
| `code`       | text        | optional                      |
| `at`         | timestamptz | starts as `now()`             |

Points to:

- `(payment_id) REFERENCES payments(id)`

Must be true:

- `((kind = ANY (ARRAY['start'::text, 'check'::text])))`
- `((outcome = ANY (ARRAY['accepted'::text, 'refused'::text, 'no_answer'::text, 'pending'::text, 'confirmed'::text, 'failed'::text])))`

Indexes:

- `btree (payment_id, at)`

### payment_callbacks

What providers sent. Only ever a reason to go and check. A repeat is refused by the unique rule.

Key: `id`. Removed: by age. Kept: 1 year.

| Column               | Type        |                               |
| -------------------- | ----------- | ----------------------------- |
| `id`                 | uuid        | starts as `gen_random_uuid()` |
| `provider`           | text        |                               |
| `provider_reference` | text        |                               |
| `body_hash`          | key_hash    |                               |
| `body`               | jsonb       |                               |
| `payment_id`         | uuid        | optional                      |
| `received_at`        | timestamptz | starts as `now()`             |
| `handled_at`         | timestamptz | optional                      |

Points to:

- `(payment_id) REFERENCES payments(id)`

Can’t repeat:

- `(provider, provider_reference, body_hash)`

Indexes:

- `btree (payment_id)`
- `btree (received_at) WHERE (handled_at IS NULL)`

### payment_reconciliations

A day of a provider's statement against the ledger, and who signed it.

Key: `id`. Removed: never. Kept: 7 years.

| Column             | Type         |                                                            |
| ------------------ | ------------ | ---------------------------------------------------------- |
| `id`               | uuid         | starts as `gen_random_uuid()`                              |
| `country`          | country_code |                                                            |
| `provider`         | text         |                                                            |
| `day`              | date         |                                                            |
| `statement_amount` | bigint       |                                                            |
| `ledger_amount`    | bigint       |                                                            |
| `difference`       | bigint       | optional, worked out: `(statement_amount - ledger_amount)` |
| `explanation`      | text         | optional                                                   |
| `signed_by`        | uuid         | optional                                                   |
| `signed_at`        | timestamptz  | optional                                                   |

Points to:

- `(country) REFERENCES countries(code)`
- `(signed_by) REFERENCES admin_users(id)`

Can’t repeat:

- `(country, provider, day)`

Must be true:

- `(((signed_by IS NULL) OR (statement_amount = ledger_amount) OR (explanation IS NOT NULL)))`

Indexes:

- `btree (signed_by)`

### refunds

Money to give back, who bears it and who decided.

Key: `id`. Removed: never. Kept: 7 years.

| Column            | Type          |                               |
| ----------------- | ------------- | ----------------------------- |
| `id`              | uuid          | starts as `gen_random_uuid()` |
| `order_id`        | uuid          |                               |
| `currency`        | currency_code |                               |
| `kind`            | text          |                               |
| `amount`          | money_amount  |                               |
| `reason`          | text          |                               |
| `status`          | text          | starts as `'requested'::text` |
| `borne_by`        | text          | optional                      |
| `business_view`   | text          | optional                      |
| `business_part`   | money_amount  | starts as `0`                 |
| `commission_back` | money_amount  | starts as `0`                 |
| `decided_by`      | uuid          | optional                      |
| `decided_at`      | timestamptz   | optional                      |
| `created_at`      | timestamptz   | starts as `now()`             |

Points to:

- `(decided_by) REFERENCES admin_users(id)`
- `(order_id, currency) REFERENCES orders(id, currency)`

Can’t repeat:

- `(id, currency)`

Must be true:

- `(((amount)::bigint > 0))`
- `((borne_by = ANY (ARRAY['business'::text, 'kiosk'::text])))`
- `((business_view = ANY (ARRAY['agrees'::text, 'disagrees'::text])))`
- `(((business_part)::bigint <= (amount)::bigint))`
- `(((status = 'requested'::text) = (decided_by IS NULL)))`
- `((kind = ANY (ARRAY['complaint'::text, 'cancelled'::text, 'overpayment'::text])))`
- `((status = ANY (ARRAY['requested'::text, 'approved'::text, 'declined'::text, 'paid'::text])))`

Indexes:

- `btree (decided_by)`
- `btree (order_id)`
- `btree (created_at) WHERE (status = 'requested'::text)`

### refund_payouts

A refund, or unmatched money, on its way back. Each can be sent back once.

Key: `id`. Removed: never. Kept: 7 years.

| Column             | Type          |                                      |
| ------------------ | ------------- | ------------------------------------ |
| `id`               | uuid          | starts as `gen_random_uuid()`        |
| `refund_id`        | uuid          | optional                             |
| `payment_id`       | uuid          | optional                             |
| `currency`         | currency_code |                                      |
| `destination`      | e164          |                                      |
| `amount`           | money_amount  |                                      |
| `status`           | payout_status | starts as `'waiting'::payout_status` |
| `approved_by`      | uuid          | optional                             |
| `request_id`       | uuid          | optional                             |
| `provider`         | text          |                                      |
| `provider_receipt` | text          | optional                             |
| `failure`          | text          | optional                             |
| `paid_at`          | timestamptz   | optional                             |
| `created_at`       | timestamptz   | starts as `now()`                    |

Points to:

- `(approved_by) REFERENCES admin_users(id)`
- `(payment_id) REFERENCES payments(id)`
- `(refund_id) REFERENCES refunds(id)`

Can’t repeat:

- `(payment_id)`
- `(refund_id)`
- `(request_id)`
- `(provider, provider_receipt) WHERE (provider_receipt IS NOT NULL)`

Must be true:

- `(((amount)::bigint > 0))`
- `(((refund_id IS NULL) <> (payment_id IS NULL)))`
- `(((status = 'paid'::payout_status) = (paid_at IS NOT NULL)))`

Indexes:

- `btree (approved_by)`

## The books

### financial_accounts

The chart of accounts. Each country has its own set, in its own money.

Key: `id`. Removed: never. Kept: for ever.

| Column     | Type          |                               |
| ---------- | ------------- | ----------------------------- |
| `id`       | uuid          | starts as `gen_random_uuid()` |
| `country`  | country_code  |                               |
| `currency` | currency_code |                               |
| `code`     | text          |                               |
| `kind`     | account_kind  |                               |

Points to:

- `(country, currency) REFERENCES countries(code, currency)`

Can’t repeat:

- `(country, code)`
- `(id, currency)`

Indexes:

- `btree (country, currency)`

### ledger_transactions

One thing that happened to money. A mistake is undone by a new one that reverses it.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column            | Type          |                               |
| ----------------- | ------------- | ----------------------------- |
| `id`              | uuid          | starts as `gen_random_uuid()` |
| `idempotency_key` | text          |                               |
| `kind`            | text          |                               |
| `currency`        | currency_code |                               |
| `status`          | text          | starts as `'posted'::text`    |
| `actor`           | text          |                               |
| `reference`       | text          |                               |
| `order_id`        | uuid          | optional                      |
| `reverses`        | uuid          | optional                      |
| `simulated`       | boolean       | starts as `false`             |
| `at`              | timestamptz   | starts as `now()`             |

Points to:

- `(order_id, currency) REFERENCES orders(id, currency)`
- `(reverses) REFERENCES ledger_transactions(id)`

Can’t repeat:

- `(id, currency)`
- `(idempotency_key)`
- `(reverses)`

Must be true:

- `((reverses IS DISTINCT FROM id))`
- `((status = 'posted'::text))`

Indexes:

- `btree (at DESC)`
- `btree (order_id, currency)`

### ledger_entries

The debits and credits of a transaction, all in one currency.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column           | Type          |           |
| ---------------- | ------------- | --------- |
| `id`             | bigint        | counts up |
| `transaction_id` | uuid          |           |
| `account_id`     | uuid          |           |
| `currency`       | currency_code |           |
| `side`           | char(1)       |           |
| `amount`         | money_amount  |           |
| `branch_id`      | uuid          | optional  |
| `rider_id`       | uuid          | optional  |
| `customer_id`    | uuid          | optional  |

Points to:

- `(account_id, currency) REFERENCES financial_accounts(id, currency)`
- `(branch_id) REFERENCES business_branches(id)`
- `(customer_id) REFERENCES customers(user_id)`
- `(rider_id) REFERENCES riders(user_id)`
- `(transaction_id, currency) REFERENCES ledger_transactions(id, currency)`

Must be true:

- `(((amount)::bigint > 0))`
- `((side = ANY (ARRAY['D'::bpchar, 'C'::bpchar])))`

Indexes:

- `btree (account_id, currency, id)`
- `btree (branch_id, account_id) WHERE (branch_id IS NOT NULL)`
- `btree (customer_id) WHERE (customer_id IS NOT NULL)`
- `btree (rider_id, account_id) WHERE (rider_id IS NOT NULL)`
- `btree (transaction_id, currency)`

### account_snapshots

Totals at the end of a day, so a balance reads one row and today's entries. Can be rebuilt.

Key: `account_id, day`. Removed: rebuilt. Kept: 7 years.

| Column          | Type         |     |
| --------------- | ------------ | --- |
| `account_id`    | uuid         |     |
| `day`           | date         |     |
| `last_entry_id` | bigint       |     |
| `debits`        | money_amount |     |
| `credits`       | money_amount |     |

Points to:

- `(account_id) REFERENCES financial_accounts(id)`

### business_settlements

Money sent to a branch for its sales. One on its way at a time, and a person approves it.

Key: `id`. Removed: cancelled before sending, never deleted. Kept: 7 years. **Rows of other shops are hidden by the database.**

| Column              | Type          |                                      |
| ------------------- | ------------- | ------------------------------------ |
| `id`                | uuid          | starts as `gen_random_uuid()`        |
| `branch_id`         | uuid          |                                      |
| `currency`          | currency_code |                                      |
| `payout_account_id` | uuid          |                                      |
| `period_from`       | timestamptz   | optional                             |
| `period_to`         | timestamptz   |                                      |
| `net`               | money_amount  |                                      |
| `status`            | payout_status | starts as `'waiting'::payout_status` |
| `prepared_by`       | text          |                                      |
| `approved_by`       | uuid          | optional                             |
| `request_id`        | uuid          | optional                             |
| `provider`          | text          |                                      |
| `provider_receipt`  | text          | optional                             |
| `failure`           | text          | optional                             |
| `sent_at`           | timestamptz   | optional                             |
| `paid_at`           | timestamptz   | optional                             |
| `created_at`        | timestamptz   | starts as `now()`                    |

Points to:

- `(approved_by) REFERENCES admin_users(id)`
- `(branch_id) REFERENCES business_branches(id)`
- `(payout_account_id) REFERENCES business_payout_accounts(id)`

Can’t repeat:

- `(request_id)`
- `(branch_id) WHERE (status = ANY (ARRAY['waiting'::payout_status, 'sending'::payout_status, 'unknown'::payout_status, 'failed'::payout_status]))`
- `(provider, provider_receipt) WHERE (provider_receipt IS NOT NULL)`

Must be true:

- `(((status = 'paid'::payout_status) = (paid_at IS NOT NULL)))`
- `(((status = ANY (ARRAY['waiting'::payout_status, 'cancelled'::payout_status])) OR (approved_by IS NOT NULL)))`
- `(((net)::bigint > 0))`

Indexes:

- `btree (payout_account_id)`
- `btree (approved_by)`
- `btree (branch_id, created_at DESC)`

### rider_payouts

A rider's pay, less cash they still hold.

Key: `id`. Removed: cancelled before sending, never deleted. Kept: 7 years.

| Column             | Type          |                                      |
| ------------------ | ------------- | ------------------------------------ |
| `id`               | uuid          | starts as `gen_random_uuid()`        |
| `rider_id`         | uuid          |                                      |
| `currency`         | currency_code |                                      |
| `destination`      | e164          |                                      |
| `period_to`        | timestamptz   |                                      |
| `gross`            | money_amount  |                                      |
| `cash_kept`        | money_amount  | starts as `0`                        |
| `net`              | money_amount  |                                      |
| `status`           | payout_status | starts as `'waiting'::payout_status` |
| `prepared_by`      | text          |                                      |
| `approved_by`      | uuid          | optional                             |
| `request_id`       | uuid          | optional                             |
| `provider`         | text          |                                      |
| `provider_receipt` | text          | optional                             |
| `failure`          | text          | optional                             |
| `sent_at`          | timestamptz   | optional                             |
| `paid_at`          | timestamptz   | optional                             |
| `created_at`       | timestamptz   | starts as `now()`                    |

Points to:

- `(approved_by) REFERENCES admin_users(id)`
- `(rider_id) REFERENCES riders(user_id)`

Can’t repeat:

- `(request_id)`
- `(rider_id) WHERE (status = ANY (ARRAY['waiting'::payout_status, 'sending'::payout_status, 'unknown'::payout_status, 'failed'::payout_status]))`
- `(provider, provider_receipt) WHERE (provider_receipt IS NOT NULL)`

Must be true:

- `(((net)::bigint = ((gross)::bigint - (cash_kept)::bigint)))`
- `(((status = 'paid'::payout_status) = (paid_at IS NOT NULL)))`
- `(((status = ANY (ARRAY['waiting'::payout_status, 'cancelled'::payout_status])) OR (approved_by IS NOT NULL)))`
- `(((net)::bigint > 0))`

Indexes:

- `btree (approved_by)`
- `btree (rider_id, created_at DESC)`

### platform_expenses

What running KIOSK costs. Each is also in the ledger.

Key: `id`. Removed: reversed, never deleted. Kept: 7 years.

| Column           | Type          |                               |
| ---------------- | ------------- | ----------------------------- |
| `id`             | uuid          | starts as `gen_random_uuid()` |
| `transaction_id` | uuid          |                               |
| `currency`       | currency_code |                               |
| `category`       | text          |                               |
| `description`    | text          |                               |
| `amount`         | money_amount  |                               |
| `spent_on`       | date          |                               |
| `receipt_key`    | text          | optional                      |
| `recorded_by`    | uuid          |                               |

Points to:

- `(receipt_key) REFERENCES uploads(key)`
- `(recorded_by) REFERENCES admin_users(id)`
- `(transaction_id, currency) REFERENCES ledger_transactions(id, currency)`

Can’t repeat:

- `(transaction_id)`

Must be true:

- `(((amount)::bigint > 0))`

Indexes:

- `btree (recorded_by)`
- `btree (receipt_key)`
- `btree (spent_on DESC)`

### subsidy_budgets

What KIOSK will spend on loss-making deliveries in a period. The database refuses to pass it.

Key: `key`. Removed: never. Kept: 7 years.

| Column    | Type         |               |
| --------- | ------------ | ------------- |
| `key`     | text         |               |
| `country` | country_code |               |
| `period`  | daterange    |               |
| `allowed` | money_amount |               |
| `used`    | money_amount | starts as `0` |

Points to:

- `(country) REFERENCES countries(code)`

Must be true:

- `(((used)::bigint <= (allowed)::bigint))`
- `EXCLUDE USING gist (country WITH =, period WITH &&)`

## Running the platform

### notifications

What someone was told. The key stops the same news being sent twice.

Key: `id`. Removed: by age. Kept: 90 days.

| Column       | Type        |                               |
| ------------ | ----------- | ----------------------------- |
| `id`         | uuid        | starts as `gen_random_uuid()` |
| `user_id`    | uuid        |                               |
| `app`        | text        |                               |
| `dedupe_key` | text        |                               |
| `title`      | text        |                               |
| `body`       | text        |                               |
| `path`       | text        | optional                      |
| `channel`    | text        | optional                      |
| `sent_at`    | timestamptz | optional                      |
| `read_at`    | timestamptz | optional                      |
| `created_at` | timestamptz | starts as `now()`             |

Points to:

- `(user_id) REFERENCES users(id) ON DELETE CASCADE`

Can’t repeat:

- `(user_id, dedupe_key)`

Must be true:

- `((channel = ANY (ARRAY['push'::text, 'sms'::text, 'none'::text])))`

Indexes:

- `btree (user_id, created_at DESC)`
- `btree (created_at) WHERE (sent_at IS NULL)`

### support_tickets

Someone asked for help. A rider's SOS is kind safety.

Key: `id`. Removed: never. Kept: 2 years.

| Column        | Type         |                               |
| ------------- | ------------ | ----------------------------- |
| `id`          | uuid         | starts as `gen_random_uuid()` |
| `country`     | country_code |                               |
| `user_id`     | uuid         |                               |
| `order_id`    | uuid         | optional                      |
| `app`         | text         |                               |
| `kind`        | text         | starts as `'support'::text`   |
| `message`     | text         |                               |
| `reply`       | text         | optional                      |
| `status`      | text         | starts as `'open'::text`      |
| `owner_id`    | uuid         | optional                      |
| `resolved_at` | timestamptz  | optional                      |
| `created_at`  | timestamptz  | starts as `now()`             |

Points to:

- `(country) REFERENCES countries(code)`
- `(order_id) REFERENCES orders(id)`
- `(owner_id) REFERENCES admin_users(id)`
- `(user_id) REFERENCES users(id)`

Must be true:

- `((app = ANY (ARRAY['customer'::text, 'business'::text, 'rider'::text])))`
- `((kind = ANY (ARRAY['support'::text, 'safety'::text])))`
- `((status = ANY (ARRAY['open'::text, 'resolved'::text])))`

Indexes:

- `btree (country, kind, created_at) WHERE (status = 'open'::text)`
- `btree (order_id)`
- `btree (owner_id)`
- `btree (user_id)`

### disputes

A disagreement about an order. It never moves money by itself: a refund does.

Key: `id`. Removed: never. Kept: 7 years.

| Column        | Type        |                               |
| ------------- | ----------- | ----------------------------- |
| `id`          | uuid        | starts as `gen_random_uuid()` |
| `order_id`    | uuid        |                               |
| `opened_by`   | uuid        |                               |
| `refund_id`   | uuid        | optional                      |
| `message`     | text        |                               |
| `outcome`     | text        | optional                      |
| `status`      | text        | starts as `'open'::text`      |
| `owner_id`    | uuid        | optional                      |
| `resolved_at` | timestamptz | optional                      |
| `created_at`  | timestamptz | starts as `now()`             |

Points to:

- `(opened_by) REFERENCES users(id)`
- `(order_id) REFERENCES orders(id)`
- `(owner_id) REFERENCES admin_users(id)`
- `(refund_id) REFERENCES refunds(id)`

Can’t repeat:

- `(order_id) WHERE (status = 'open'::text)`

Must be true:

- `((status = ANY (ARRAY['open'::text, 'resolved'::text])))`

Indexes:

- `btree (opened_by)`
- `btree (owner_id)`
- `btree (refund_id)`

### audit_logs

Everything staff did, and what was refused.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column       | Type         |                   |
| ------------ | ------------ | ----------------- |
| `id`         | bigint       | counts up         |
| `country`    | country_code | optional          |
| `actor`      | text         |                   |
| `actor_role` | text         | optional          |
| `action`     | text         |                   |
| `target`     | text         |                   |
| `ip`         | inet         | optional          |
| `outcome`    | text         |                   |
| `at`         | timestamptz  | starts as `now()` |

Points to:

- `(country) REFERENCES countries(code)`

Must be true:

- `((outcome = ANY (ARRAY['ok'::text, 'denied'::text, 'failed'::text])))`

Indexes:

- `btree (actor, at DESC)`
- `btree (at DESC)`

### system_settings

Fees, pay, limits and languages, by version. The newest that has started applies.

Key: `id`. Removed: never. Kept: 7 years. **The database refuses any change or deletion.**

| Column           | Type         |                   |
| ---------------- | ------------ | ----------------- |
| `id`             | bigint       | counts up         |
| `country`        | country_code |                   |
| `key`            | text         |                   |
| `value`          | jsonb        |                   |
| `effective_from` | timestamptz  |                   |
| `note`           | text         | optional          |
| `set_by`         | uuid         | optional          |
| `created_at`     | timestamptz  | starts as `now()` |

Points to:

- `(country) REFERENCES countries(code)`
- `(set_by) REFERENCES admin_users(id)`

Indexes:

- `btree (country, key, effective_from DESC, id DESC)`

### outbox_events

News saved in the same transaction as the change, and sent by a worker, so a crash loses nothing.

Key: `id`. Removed: by age. Kept: 7 days after handling.

| Column       | Type        |                         |
| ------------ | ----------- | ----------------------- |
| `id`         | bigint      | counts up               |
| `topic`      | text        |                         |
| `subject_id` | uuid        |                         |
| `payload`    | jsonb       | starts as `'{}'::jsonb` |
| `created_at` | timestamptz | starts as `now()`       |
| `handled_at` | timestamptz | optional                |
| `attempts`   | smallint    | starts as `0`           |

Indexes:

- `btree (id) WHERE (handled_at IS NULL)`

### incidents

A problem that needs a person.

Key: `id`. Removed: by age. Kept: 90 days after closing.

| Column      | Type        |                               |
| ----------- | ----------- | ----------------------------- |
| `id`        | uuid        | starts as `gen_random_uuid()` |
| `key`       | text        |                               |
| `level`     | text        |                               |
| `title`     | text        |                               |
| `detail`    | text        |                               |
| `opened_at` | timestamptz | starts as `now()`             |
| `closed_at` | timestamptz | optional                      |
| `told_at`   | timestamptz | optional                      |

Can’t repeat:

- `(key) WHERE (closed_at IS NULL)`

Must be true:

- `((level = ANY (ARRAY['critical'::text, 'warning'::text])))`

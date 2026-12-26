# The database, table by table

Written by `npm run docs:db` from [`apps/backend/src/models`](../../apps/backend/src/models). Don’t edit it by hand.
[DATABASE_DESIGN.md](../DATABASE_DESIGN.md) explains the rules, and [the diagrams](../diagrams/database.md) show the links.

82 tables, 125 foreign keys. A `bigint` holds a whole number of the currency’s smallest unit, or a count.
A `jsonb` column is a list that belongs to its row and is only ever read and written with it.

## People and access

### accounts

A person, known by their phone number.

| Column                  | Type                     |                                                                          |
| ----------------------- | ------------------------ | ------------------------------------------------------------------------ |
| `id`                    | text                     | the key                                                                  |
| `country`               | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                            |
| `phone`                 | text                     | can’t repeat                                                             |
| `name`                  | text                     | starts as `""`                                                           |
| `email`                 | text                     | optional                                                                 |
| `language`              | text                     | `en` `sw` `lg` `rw` `fr` `ha` `yo` `ig` `tw` `am` `om`, starts as `"en"` |
| `credit`                | bigint                   | starts as `0`                                                            |
| `referral_code`         | text                     | optional, can’t repeat                                                   |
| `active_role`           | text                     | `customer` `business` `rider`, starts as `"customer"`                    |
| `limits`                | text[]                   | `everything` `ordering` `cash` `promotions`, starts as `'{}'::text[]`    |
| `limits_until`          | timestamp with time zone | optional                                                                 |
| `limits_reason`         | text                     | optional                                                                 |
| `deletion_requested_at` | timestamp with time zone | optional                                                                 |
| `deletion_purge_after`  | timestamp with time zone | optional                                                                 |
| `deletion_purged_at`    | timestamp with time zone | optional                                                                 |
| `created_at`            | timestamp with time zone |                                                                          |
| `updated_at`            | timestamp with time zone |                                                                          |

Must be true:

- `credit >= 0`

Indexes:

- `deletion_purge_after` · only where `deletion_purge_after is not null`

### role_grants

Which apps a person may use, and who approved it.

| Column        | Type                     |                                                                           |
| ------------- | ------------------------ | ------------------------------------------------------------------------- |
| `id`          | text                     | the key                                                                   |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                             |
| `account_id`  | text                     | → `accounts`                                                              |
| `role`        | text                     | `customer` `business` `rider`                                             |
| `status`      | text                     | `pending` `approved` `rejected`                                           |
| `business_id` | text                     | optional, → `businesses`                                                  |
| `staff_role`  | text                     | optional, `owner` `manager` `cashier` `order_manager` `inventory_manager` |
| `rider_id`    | text                     | optional, → `riders`                                                      |
| `note`        | text                     | optional                                                                  |
| `decided_by`  | text                     | optional, → `admin_users`                                                 |
| `decided_at`  | timestamp with time zone | optional                                                                  |
| `created_at`  | timestamp with time zone |                                                                           |
| `updated_at`  | timestamp with time zone |                                                                           |

Indexes:

- `role, status, updated_at`
- `business_id`
- `rider_id`

### sessions

One signed-in app on one phone. Only hashes of its keys.

Rows are deleted at `expires_at`.

| Column              | Type                     |                                         |
| ------------------- | ------------------------ | --------------------------------------- |
| `id`                | text                     | the key                                 |
| `token_hash`        | text                     | can’t repeat                            |
| `access_expires_at` | timestamp with time zone |                                         |
| `refresh_hash`      | text                     | can’t repeat                            |
| `parent_hash`       | text                     | optional                                |
| `used`              | boolean                  | starts as `false`                       |
| `spent`             | text[]                   | starts as `'{}'::text[]`                |
| `account_id`        | text                     | → `accounts`                            |
| `active_role`       | text                     | `customer` `business` `rider`           |
| `app`               | text                     | optional, `customer` `business` `rider` |
| `expires_at`        | timestamp with time zone |                                         |
| `device`            | text                     | optional                                |
| `push_token`        | text                     | optional                                |
| `created_at`        | timestamp with time zone |                                         |
| `updated_at`        | timestamp with time zone |                                         |

Indexes:

- `account_id`
- `parent_hash`
- `spent` · gin
- `expires_at`

### otp_codes

The sign-in code waiting for a number.

Rows are deleted at `expires_at`.

| Column         | Type                     |               |
| -------------- | ------------------------ | ------------- |
| `id`           | text                     | the key       |
| `phone`        | text                     | can’t repeat  |
| `code_hash`    | text                     |               |
| `attempts`     | integer                  | starts as `0` |
| `expires_at`   | timestamp with time zone |               |
| `last_sent_at` | timestamp with time zone |               |
| `created_at`   | timestamp with time zone |               |
| `updated_at`   | timestamp with time zone |               |

### risk_events

Something unusual about orders for other people. A sign to look at, never proof.

| Column        | Type                     |                                                                                                                                                                    |
| ------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`          | text                     | the key                                                                                                                                                            |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                                                      |
| `kind`        | text                     | `many_people` `too_many` `large_first` `failed_before` `not_expected` `wrong_address` `cant_receive` `late_change` `gps_fake` `gps_jump` `far_pickup` `far_finish` |
| `account_id`  | text                     | → `accounts`                                                                                                                                                       |
| `order_id`    | text                     | optional, → `orders`                                                                                                                                               |
| `phone_hash`  | text                     | optional                                                                                                                                                           |
| `detail`      | text                     | starts as `""`                                                                                                                                                     |
| `at`          | timestamp with time zone |                                                                                                                                                                    |
| `outcome`     | text                     | optional, `innocent` `watching` `case_opened`                                                                                                                      |
| `note`        | text                     | optional                                                                                                                                                           |
| `reviewed_by` | text                     | optional, → `admin_users`                                                                                                                                          |
| `reviewed_at` | timestamp with time zone | optional                                                                                                                                                           |

Indexes:

- `country, at ↓`
- `account_id, at ↓`
- `order_id`

### sign_in_events

What happened when people signed in, as keyed hashes, to spot abuse.

Rows are deleted at `expires_at`.

| Column        | Type                     |                                          |
| ------------- | ------------------------ | ---------------------------------------- |
| `id`          | text                     | the key                                  |
| `kind`        | text                     | `sent` `verified` `wrong_code` `refused` |
| `phone_hash`  | text                     |                                          |
| `device_hash` | text                     | optional                                 |
| `ip_hash`     | text                     |                                          |
| `reason`      | text                     | optional                                 |
| `at`          | timestamp with time zone |                                          |
| `expires_at`  | timestamp with time zone |                                          |

Indexes:

- `phone_hash, at ↓`
- `device_hash, at ↓`
- `ip_hash, at ↓`
- `kind, at ↓`
- `expires_at`

### rate_limits

How often something was tried in a period.

Rows are deleted at `expires_at`.

| Column       | Type                     |              |
| ------------ | ------------------------ | ------------ |
| `id`         | text                     | the key      |
| `key`        | text                     | can’t repeat |
| `count`      | integer                  |              |
| `expires_at` | timestamp with time zone |              |

Indexes:

- `expires_at`

### admin_users

KIOSK staff.

| Column            | Type                     |                                                                    |
| ----------------- | ------------------------ | ------------------------------------------------------------------ |
| `id`              | text                     | the key                                                            |
| `email`           | text                     | can’t repeat                                                       |
| `name`            | text                     |                                                                    |
| `phone`           | text                     | optional                                                           |
| `role`            | text                     | → `admin_roles`                                                    |
| `countries`       | text[]                   | `KE` `UG` `TZ` `RW` `GH` `NG`, starts as `'{KE}'::text[]`          |
| `password_hash`   | text                     |                                                                    |
| `totp_secret`     | text                     |                                                                    |
| `last_totp_step`  | integer                  | starts as `0`                                                      |
| `set_up_until`    | timestamp with time zone | optional                                                           |
| `failed_attempts` | integer                  | starts as `0`                                                      |
| `locked_until`    | timestamp with time zone | optional                                                           |
| `made_by`         | text                     | optional                                                           |
| `invited_by`      | text                     | optional, → `admin_users`                                          |
| `active`          | boolean                  | starts as `true`                                                   |
| `status`          | text                     | `active` `suspended` `deactivated` `deleted`, starts as `"active"` |
| `status_at`       | timestamp with time zone | optional                                                           |
| `status_note`     | text                     | optional                                                           |
| `last_sign_in_at` | timestamp with time zone | optional                                                           |
| `pins`            | text[]                   | starts as `'{}'::text[]`                                           |
| `layout`          | jsonb                    | optional                                                           |
| `created_at`      | timestamp with time zone |                                                                    |
| `updated_at`      | timestamp with time zone |                                                                    |

Must be true:

- `active = (status = 'active')`

Indexes:

- `role`

### admin_sessions

A signed-in member of staff.

Rows are deleted at `expires_at`.

| Column           | Type                     |                 |
| ---------------- | ------------------------ | --------------- |
| `id`             | text                     | the key         |
| `token_hash`     | text                     | can’t repeat    |
| `admin_user_id`  | text                     | → `admin_users` |
| `expires_at`     | timestamp with time zone |                 |
| `ip`             | text                     | optional        |
| `agent`          | text                     | optional        |
| `seen_at`        | timestamp with time zone | optional        |
| `changed_at`     | timestamp with time zone | optional        |
| `previous_hash`  | text                     | optional        |
| `previous_until` | timestamp with time zone | optional        |
| `created_at`     | timestamp with time zone |                 |
| `updated_at`     | timestamp with time zone |                 |

Indexes:

- `admin_user_id`
- `previous_hash`

### admin_roles

The staff roles: nine that come with KIOSK, and any the owner makes.

| Column       | Type                     |                                                                                                                        |
| ------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `id`         | text                     | the key                                                                                                                |
| `key`        | text                     | can’t repeat                                                                                                           |
| `name`       | text                     |                                                                                                                        |
| `note`       | text                     | starts as `""`                                                                                                         |
| `dashboard`  | text                     | `platform` `operations` `finance` `business` `support` `riders` `marketing` `analytics` `viewer`, starts as `"viewer"` |
| `built_in`   | boolean                  | starts as `false`                                                                                                      |
| `retired_at` | timestamp with time zone | optional                                                                                                               |
| `by`         | text                     |                                                                                                                        |
| `created_at` | timestamp with time zone |                                                                                                                        |
| `updated_at` | timestamp with time zone |                                                                                                                        |

Must be true:

- `key ~ '^[a-z][a-z0-9_]{1,59}$'`
- `not (built_in and retired_at is not null)`

Indexes:

- `lower(name)` · **can’t repeat** · only where `retired_at is null`

### admin_invitations

Someone asked to join the staff. Only a hash of the link.

| Column          | Type                     |                                                       |
| --------------- | ------------------------ | ----------------------------------------------------- |
| `id`            | text                     | the key                                               |
| `email`         | text                     |                                                       |
| `name`          | text                     |                                                       |
| `phone`         | text                     | optional                                              |
| `role`          | text                     | → `admin_roles`                                       |
| `countries`     | text[]                   | `KE` `UG` `TZ` `RW` `GH` `NG`                         |
| `token_hash`    | text                     | can’t repeat                                          |
| `expires_at`    | timestamp with time zone |                                                       |
| `status`        | text                     | `pending` `accepted` `revoked`, starts as `"pending"` |
| `invited_by`    | text                     | → `admin_users`                                       |
| `shown_to`      | text                     | optional, → `admin_users`                             |
| `sent`          | integer                  | starts as `1`                                         |
| `sent_at`       | timestamp with time zone |                                                       |
| `accepted_at`   | timestamp with time zone | optional                                              |
| `admin_user_id` | text                     | optional, → `admin_users`                             |
| `created_at`    | timestamp with time zone |                                                       |
| `updated_at`    | timestamp with time zone |                                                       |

Indexes:

- `email` · **can’t repeat** · only where `status = 'pending'`
- `created_at ↓`

### admin_resets

A link to choose a new staff password. Only its hash.

Rows are deleted 30 days after `expires_at`.

| Column          | Type                     |                           |
| --------------- | ------------------------ | ------------------------- |
| `id`            | text                     | the key                   |
| `admin_user_id` | text                     | → `admin_users`           |
| `token_hash`    | text                     | can’t repeat              |
| `expires_at`    | timestamp with time zone |                           |
| `used_at`       | timestamp with time zone | optional                  |
| `authenticator` | boolean                  | starts as `false`         |
| `asked_by`      | text                     | optional, → `admin_users` |
| `shown_to`      | text                     | optional, → `admin_users` |
| `created_at`    | timestamp with time zone |                           |
| `updated_at`    | timestamp with time zone |                           |

Indexes:

- `admin_user_id`

### admin_sign_ins

Every staff sign-in and refused try. Never changed.

**The database refuses any change or deletion.**

| Column          | Type                     |                           |
| --------------- | ------------------------ | ------------------------- |
| `id`            | text                     | the key                   |
| `admin_user_id` | text                     | optional, → `admin_users` |
| `email`         | text                     |                           |
| `ok`            | boolean                  |                           |
| `reason`        | text                     | optional                  |
| `ip`            | text                     | optional                  |
| `agent`         | text                     | optional                  |
| `odd`           | text                     | optional                  |
| `at`            | timestamp with time zone |                           |

Indexes:

- `at ↓`
- `admin_user_id, at ↓`
- `email, at ↓`

### role_access

What each staff role may open and do, by version.

**The database refuses any change or deletion.**

| Column     | Type                     |                                                    |
| ---------- | ------------------------ | -------------------------------------------------- |
| `id`       | text                     | the key                                            |
| `role`     | text                     | → `admin_roles`                                    |
| `sections` | text[]                   | one of 27 values                                   |
| `manage`   | text[]                   | optional, one of 27 values                         |
| `powers`   | text[]                   | one of 25 values                                   |
| `without`  | text[]                   | `create` `edit` `delete`, starts as `'{}'::text[]` |
| `by`       | text                     |                                                    |
| `reason`   | text                     |                                                    |
| `at`       | timestamp with time zone |                                                    |

Indexes:

- `role, at ↓`

### approvals

A large change waiting for a second member of staff.

| Column         | Type                     |                                                                                      |
| -------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `id`           | text                     | the key                                                                              |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                        |
| `kind`         | text                     | one of 17 values                                                                     |
| `title`        | text                     |                                                                                      |
| `detail`       | text                     | starts as `""`                                                                       |
| `amount`       | bigint                   | optional                                                                             |
| `input`        | jsonb                    |                                                                                      |
| `subject_kind` | text                     | optional, one of 19 values                                                           |
| `subject_id`   | text                     | optional                                                                             |
| `reason`       | text                     |                                                                                      |
| `asked_by`     | text                     | → `admin_users`                                                                      |
| `status`       | text                     | `waiting` `approved` `refused` `withdrawn` `expired` `failed`, starts as `"waiting"` |
| `decided_by`   | text                     | optional, → `admin_users`                                                            |
| `decided_at`   | timestamp with time zone | optional                                                                             |
| `note`         | text                     | optional                                                                             |
| `done_at`      | timestamp with time zone | optional                                                                             |
| `expires_at`   | timestamp with time zone |                                                                                      |
| `created_at`   | timestamp with time zone |                                                                                      |
| `updated_at`   | timestamp with time zone |                                                                                      |

Must be true:

- `status <> 'approved' or decided_by <> asked_by`
- `amount >= 0`

Indexes:

- `status, created_at ↓`
- `asked_by`

### audit_logs

Everything staff did, and what was refused.

**The database refuses any change or deletion.**

| Column         | Type                     |                               |
| -------------- | ------------------------ | ----------------------------- |
| `id`           | text                     | the key                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `actor`        | text                     |                               |
| `actor_role`   | text                     | optional                      |
| `actor_id`     | text                     | optional                      |
| `session_id`   | text                     | optional                      |
| `action`       | text                     |                               |
| `target`       | text                     |                               |
| `ip`           | text                     | optional                      |
| `agent`        | text                     | optional                      |
| `outcome`      | text                     | `ok` `denied` `failed`        |
| `reason`       | text                     | optional                      |
| `subject_kind` | text                     | optional, one of 19 values    |
| `subject_id`   | text                     | optional                      |
| `before`       | jsonb                    | optional                      |
| `after`        | jsonb                    | optional                      |
| `approval_id`  | text                     | optional, → `approvals`       |
| `sensitive`    | boolean                  | starts as `false`             |
| `at`           | timestamp with time zone |                               |

Indexes:

- `at ↓`
- `actor, at ↓`
- `subject_kind, subject_id, at ↓`
- `at ↓` · only where `sensitive`

### uploads

A file someone was allowed to send.

| Column         | Type                     |                                         |
| -------------- | ------------------------ | --------------------------------------- |
| `id`           | text                     | the key                                 |
| `key`          | text                     | can’t repeat                            |
| `account_id`   | text                     | → `accounts`                            |
| `purpose`      | text                     | `document` `product` `proof` `evidence` |
| `content_type` | text                     |                                         |
| `size`         | integer                  |                                         |
| `attached`     | boolean                  | starts as `false`                       |
| `created_at`   | timestamp with time zone |                                         |
| `updated_at`   | timestamp with time zone |                                         |

Indexes:

- `account_id`

### consents

Each yes or no to offers and news, with the time and place.

**The database refuses any change or deletion.**

| Column       | Type                     |              |
| ------------ | ------------------------ | ------------ |
| `id`         | text                     | the key      |
| `account_id` | text                     | → `accounts` |
| `kind`       | text                     | `marketing`  |
| `given`      | boolean                  |              |
| `source`     | text                     |              |
| `at`         | timestamp with time zone |              |

Indexes:

- `account_id, kind, at ↓`

### privacy_requests

Someone asked for a copy of their data, or for it to go.

| Column        | Type                     |                                                     |
| ------------- | ------------------------ | --------------------------------------------------- |
| `id`          | text                     | the key                                             |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                       |
| `kind`        | text                     | `deletion` `export`                                 |
| `account_id`  | text                     | → `accounts`                                        |
| `received`    | text                     |                                                     |
| `status`      | text                     | `open` `ready` `done` `refused`, starts as `"open"` |
| `opened_by`   | text                     |                                                     |
| `note`        | text                     | optional                                            |
| `approval_id` | text                     | optional, → `approvals`                             |
| `due_at`      | timestamp with time zone |                                                     |
| `ready_until` | timestamp with time zone | optional                                            |
| `done_at`     | timestamp with time zone | optional                                            |
| `created_at`  | timestamp with time zone |                                                     |
| `updated_at`  | timestamp with time zone |                                                     |

Indexes:

- `status, due_at`
- `account_id`

### disclosures

What an authority was given, on what grounds, and who agreed.

**The database refuses any change or deletion.**

| Column        | Type                     |                               |
| ------------- | ------------------------ | ----------------------------- |
| `id`          | text                     | the key                       |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id`  | text                     | optional, → `accounts`        |
| `asked_by`    | text                     |                               |
| `authority`   | text                     |                               |
| `received_on` | timestamp with time zone |                               |
| `disclosed`   | text                     |                               |
| `told`        | text                     | `yes` `not_yet` `not_allowed` |
| `told_note`   | text                     |                               |
| `by`          | text                     |                               |
| `approval_id` | text                     | → `approvals`                 |
| `at`          | timestamp with time zone |                               |

Indexes:

- `at ↓`
- `account_id`

### purges

Each time records past their date were removed.

Rows are deleted 400 days after `at`.

| Column     | Type                     |         |
| ---------- | ------------------------ | ------- |
| `id`       | text                     | the key |
| `accounts` | integer                  |         |
| `expired`  | integer                  |         |
| `at`       | timestamp with time zone |         |

Indexes:

- `at ↓`

## Shops and what they sell

### businesses

A shop: its own stock, staff, hours, Till and approval. A branch is a business with a `parent_id`.

| Column                | Type                     |                                                       |
| --------------------- | ------------------------ | ----------------------------------------------------- |
| `id`                  | text                     | the key                                               |
| `country`             | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                         |
| `name`                | text                     |                                                       |
| `category`            | text                     | → `categories`                                        |
| `subcategories`       | text[]                   | starts as `'{}'::text[]`                              |
| `estate`              | text                     |                                                       |
| `landmark`            | text                     |                                                       |
| `location`            | point                    | optional                                              |
| `opens_at`            | text                     |                                                       |
| `closes_at`           | text                     |                                                       |
| `open`                | boolean                  | starts as `false`                                     |
| `week`                | jsonb                    | starts as `'[]'::jsonb`                               |
| `special_days`        | jsonb                    | starts as `'[]'::jsonb`                               |
| `timezone`            | text                     | optional                                              |
| `pause_kind`          | text                     | optional, `paused` `closed` `emergency`               |
| `pause_since`         | timestamp with time zone | optional                                              |
| `pause_until`         | timestamp with time zone | optional                                              |
| `pause_note`          | text                     | optional                                              |
| `open_until`          | timestamp with time zone | optional                                              |
| `takes_scheduled`     | boolean                  | starts as `false`                                     |
| `min_order`           | bigint                   | starts as `0`                                         |
| `delivery_modes`      | text[]                   | `kiosk_rider` `own_staff` `pickup`                    |
| `till`                | text                     |                                                       |
| `till_kind`           | text                     | `till` `paybill`, starts as `"till"`                  |
| `phone`               | text                     | optional                                              |
| `kra_pin`             | text                     |                                                       |
| `status`              | text                     | `pending` `active` `suspended`, starts as `"pending"` |
| `cover`               | text                     | optional                                              |
| `rating`              | double precision         | optional                                              |
| `rating_count`        | integer                  | starts as `0`                                         |
| `review`              | boolean                  | starts as `false`                                     |
| `documents`           | jsonb                    | starts as `'[]'::jsonb`                               |
| `parent_id`           | text                     | optional, → `businesses`                              |
| `payout_hold`         | boolean                  | starts as `false`                                     |
| `featured_until`      | timestamp with time zone | optional                                              |
| `radius_km`           | double precision         | optional                                              |
| `areas`               | text[]                   | starts as `'{}'::text[]`                              |
| `delivery_hours_from` | text                     | optional                                              |
| `delivery_hours_to`   | text                     | optional                                              |
| `returns_policy`      | text                     | optional                                              |
| `licence_stop`        | boolean                  | starts as `false`                                     |
| `created_at`          | timestamp with time zone |                                                       |
| `updated_at`          | timestamp with time zone |                                                       |

Must be true:

- `rating between 0 and 5`
- `radius_km > 0`
- `pause_kind is not null or (pause_since is null and pause_until is null and pause_note is null)`
- `min_order >= 0`

Indexes:

- `location` · gist
- `country, status, category, estate`
- `parent_id`

### shop_hour_changes

Every change to when a shop is open, and who made it.

**The database refuses any change or deletion.**

| Column        | Type                     |                                                                   |
| ------------- | ------------------------ | ----------------------------------------------------------------- |
| `id`          | text                     | the key                                                           |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                     |
| `business_id` | text                     | → `businesses`                                                    |
| `by`          | text                     |                                                                   |
| `by_kind`     | text                     | `business` `staff`                                                |
| `kind`        | text                     | `week` `special_days` `scheduling` `paused` `reopened` `timezone` |
| `before`      | text                     |                                                                   |
| `after`       | text                     |                                                                   |
| `at`          | timestamp with time zone |                                                                   |

Indexes:

- `business_id, at ↓`

### staff

Who works in a business, and as what.

| Column        | Type                     |                                                                 |
| ------------- | ------------------------ | --------------------------------------------------------------- |
| `id`          | text                     | the key                                                         |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                   |
| `business_id` | text                     | → `businesses`                                                  |
| `account_id`  | text                     | → `accounts`                                                    |
| `staff_role`  | text                     | `owner` `manager` `cashier` `order_manager` `inventory_manager` |
| `active`      | boolean                  | starts as `true`                                                |
| `created_at`  | timestamp with time zone |                                                                 |
| `updated_at`  | timestamp with time zone |                                                                 |

Indexes:

- `account_id`

### applications

A registration of a business or rider, or new details for one, and where it stands.

| Column              | Type                     |                                                                                                                                                |
| ------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | text                     | the key                                                                                                                                        |
| `country`           | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                                  |
| `reference`         | text                     | can’t repeat                                                                                                                                   |
| `account_id`        | text                     | → `accounts`                                                                                                                                   |
| `role`              | text                     | `business` `rider`                                                                                                                             |
| `kind`              | text                     | `registration` `change`, starts as `"registration"`                                                                                            |
| `status`            | text                     | `draft` `submitted` `pending_review` `under_verification` `info_required` `approved` `rejected` `suspended` `deactivated`, starts as `"draft"` |
| `step`              | integer                  | starts as `0`                                                                                                                                  |
| `form`              | jsonb                    | starts as `'{}'::jsonb`                                                                                                                        |
| `documents`         | jsonb                    | starts as `'[]'::jsonb`                                                                                                                        |
| `id_sealed`         | text                     | optional                                                                                                                                       |
| `id_hash`           | text                     | optional                                                                                                                                       |
| `asked`             | text[]                   | starts as `'{}'::text[]`                                                                                                                       |
| `note`              | text                     | optional                                                                                                                                       |
| `submitted_at`      | timestamp with time zone | optional                                                                                                                                       |
| `reviewer_id`       | text                     | optional, → `admin_users`                                                                                                                      |
| `review_started_at` | timestamp with time zone | optional                                                                                                                                       |
| `decided_by`        | text                     | optional, → `admin_users`                                                                                                                      |
| `decided_at`        | timestamp with time zone | optional                                                                                                                                       |
| `business_id`       | text                     | optional, → `businesses`                                                                                                                       |
| `rider_id`          | text                     | optional, → `riders`                                                                                                                           |
| `created_at`        | timestamp with time zone |                                                                                                                                                |
| `updated_at`        | timestamp with time zone |                                                                                                                                                |

Indexes:

- `country, role, id_hash` · **can’t repeat** · only where `kind = 'registration' and status not in ('draft', 'rejected')`
- `role, status, submitted_at`
- `id_hash`
- `business_id`
- `rider_id`

### application_events

Every change of a registration, who made it and what they were told.

**The database refuses any change or deletion.**

| Column           | Type                     |                                                                                                                                     |
| ---------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | text                     | the key                                                                                                                             |
| `country`        | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                       |
| `application_id` | text                     | → `applications`                                                                                                                    |
| `from`           | text                     | optional, `draft` `submitted` `pending_review` `under_verification` `info_required` `approved` `rejected` `suspended` `deactivated` |
| `to`             | text                     | `draft` `submitted` `pending_review` `under_verification` `info_required` `approved` `rejected` `suspended` `deactivated`           |
| `by_kind`        | text                     | `applicant` `staff` `system`                                                                                                        |
| `by`             | text                     | optional                                                                                                                            |
| `note`           | text                     | optional                                                                                                                            |
| `detail`         | text                     | optional                                                                                                                            |
| `at`             | timestamp with time zone |                                                                                                                                     |

Indexes:

- `application_id, at`

### categories

The kinds of shop, and what is under each. Staff change them.

| Column       | Type                     |                          |
| ------------ | ------------------------ | ------------------------ |
| `id`         | text                     | the key                  |
| `key`        | text                     | can’t repeat             |
| `label`      | text                     |                          |
| `icon`       | text                     | one of 25 values         |
| `parent_key` | text                     | optional, → `categories` |
| `restricted` | boolean                  | starts as `false`        |
| `active`     | boolean                  | starts as `true`         |
| `sort`       | integer                  | starts as `0`            |
| `created_at` | timestamp with time zone |                          |
| `updated_at` | timestamp with time zone |                          |

Must be true:

- `key ~ '^[a-z][a-z0-9_]{1,39}$'`

### products

Something a business sells, with how many there are.

| Column                 | Type                     |                               |
| ---------------------- | ------------------------ | ----------------------------- |
| `id`                   | text                     | the key                       |
| `country`              | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `business_id`          | text                     | → `businesses`                |
| `name`                 | text                     |                               |
| `description`          | text                     | starts as `""`                |
| `section`              | text                     |                               |
| `price`                | bigint                   |                               |
| `was_price`            | bigint                   | optional                      |
| `variants`             | jsonb                    | starts as `'[]'::jsonb`       |
| `addons`               | jsonb                    | starts as `'[]'::jsonb`       |
| `stock`                | integer                  | starts as `0`                 |
| `low_stock_at`         | integer                  | starts as `0`                 |
| `available`            | boolean                  | starts as `true`              |
| `blocked`              | boolean                  | starts as `false`             |
| `reports`              | integer                  | starts as `0`                 |
| `images`               | text[]                   | starts as `'{}'::text[]`      |
| `flags_prescription`   | boolean                  | starts as `false`             |
| `flags_age_restricted` | boolean                  | starts as `false`             |
| `flags_age_cleared`    | boolean                  | starts as `false`             |
| `fabric`               | text                     | optional                      |
| `measurements`         | text[]                   | starts as `'{}'::text[]`      |
| `make_days`            | integer                  | optional                      |
| `final_sale`           | boolean                  | starts as `false`             |
| `created_at`           | timestamp with time zone |                               |
| `updated_at`           | timestamp with time zone |                               |

Must be true:

- `stock >= 0`
- `low_stock_at >= 0`
- `make_days between 1 and 120`
- `price >= 0`
- `was_price >= 0`

Indexes:

- `business_id, section, name`

### price_changes

Every change to a price, from what to what, and who made it.

**The database refuses any change or deletion.**

| Column        | Type                     |                               |
| ------------- | ------------------------ | ----------------------------- |
| `id`          | text                     | the key                       |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `business_id` | text                     |                               |
| `product_id`  | text                     |                               |
| `product`     | text                     |                               |
| `what`        | text                     |                               |
| `before`      | bigint                   | optional                      |
| `after`       | bigint                   | optional                      |
| `jump`        | boolean                  | starts as `false`             |
| `by`          | text                     |                               |
| `at`          | timestamp with time zone |                               |

Must be true:

- `before >= 0`
- `after >= 0`

Indexes:

- `product_id, at ↓`
- `business_id, at ↓`

### stock_moves

Every change to stock, and why.

**The database refuses any change or deletion.**

| Column        | Type                     |                                                             |
| ------------- | ------------------------ | ----------------------------------------------------------- |
| `id`          | text                     | the key                                                     |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                               |
| `product_id`  | text                     |                                                             |
| `business_id` | text                     | → `businesses`                                              |
| `change`      | integer                  |                                                             |
| `reason`      | text                     | `restock` `adjustment` `damaged` `return` `order` `counter` |
| `balance`     | integer                  |                                                             |
| `variant`     | text                     | optional                                                    |
| `by`          | text                     |                                                             |
| `created_at`  | timestamp with time zone |                                                             |
| `updated_at`  | timestamp with time zone |                                                             |

Must be true:

- `balance >= 0`

Indexes:

- `business_id, created_at ↓`
- `product_id, created_at ↓`

### counter_sales

A sale in the shop, outside KIOSK. None of this money is KIOSK’s.

| Column        | Type                     |                                |
| ------------- | ------------------------ | ------------------------------ |
| `id`          | text                     | the key                        |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`  |
| `business_id` | text                     | → `businesses`                 |
| `by`          | text                     | → `accounts`                   |
| `client_key`  | text                     |                                |
| `items`       | jsonb                    | starts as `'[]'::jsonb`        |
| `total`       | bigint                   |                                |
| `method`      | text                     | `cash` `mobile_money` `credit` |
| `reference`   | text                     | optional                       |
| `note`        | text                     | optional                       |
| `voided_at`   | timestamp with time zone | optional                       |
| `voided_by`   | text                     | optional, → `accounts`         |
| `created_at`  | timestamp with time zone |                                |
| `updated_at`  | timestamp with time zone |                                |

Must be true:

- `total >= 0`

Indexes:

- `business_id, created_at ↓`

### product_reports

A customer says a listing is wrong.

| Column       | Type                     |                               |
| ------------ | ------------------------ | ----------------------------- |
| `id`         | text                     | the key                       |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `product_id` | text                     | → `products`, goes with it    |
| `account_id` | text                     | → `accounts`                  |
| `reason`     | text                     |                               |
| `created_at` | timestamp with time zone |                               |
| `updated_at` | timestamp with time zone |                               |

### favourites

Shops someone has saved.

| Column        | Type                     |                               |
| ------------- | ------------------------ | ----------------------------- |
| `id`          | text                     | the key                       |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id`  | text                     | → `accounts`                  |
| `business_id` | text                     | → `businesses`                |
| `created_at`  | timestamp with time zone |                               |
| `updated_at`  | timestamp with time zone |                               |

### saved_products

Products someone has saved.

| Column       | Type                     |                               |
| ------------ | ------------------------ | ----------------------------- |
| `id`         | text                     | the key                       |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id` | text                     | → `accounts`                  |
| `product_id` | text                     | → `products`, goes with it    |
| `created_at` | timestamp with time zone |                               |
| `updated_at` | timestamp with time zone |                               |

Indexes:

- `product_id`

### licences

A shop’s licence to sell goods with a minimum age, and who checked it.

| Column        | Type                     |                                                                              |
| ------------- | ------------------------ | ---------------------------------------------------------------------------- |
| `id`          | text                     | the key                                                                      |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                |
| `business_id` | text                     | → `businesses`                                                               |
| `kind`        | text                     |                                                                              |
| `number`      | text                     |                                                                              |
| `issuer`      | text                     |                                                                              |
| `file_key`    | text                     |                                                                              |
| `expires_at`  | timestamp with time zone |                                                                              |
| `status`      | text                     | `pending` `approved` `rejected` `expired` `withdrawn`, starts as `"pending"` |
| `sent_by`     | text                     | → `accounts`                                                                 |
| `terms`       | text                     |                                                                              |
| `note`        | text                     | optional                                                                     |
| `decided_by`  | text                     | optional                                                                     |
| `decided_at`  | timestamp with time zone | optional                                                                     |
| `created_at`  | timestamp with time zone |                                                                              |
| `updated_at`  | timestamp with time zone |                                                                              |

Indexes:

- `business_id, status`
- `country, status, expires_at`

### restricted_events

Every sale, refusal and ID check for those goods, and every licence decision.

**The database refuses any change or deletion.**

| Column        | Type                     |                                                                                                                                                                                         |
| ------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | text                     | the key                                                                                                                                                                                 |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                                                                           |
| `at`          | timestamp with time zone |                                                                                                                                                                                         |
| `kind`        | text                     | `order_placed` `order_refused` `id_checked` `not_handed_over` `licence_sent` `licence_approved` `licence_rejected` `licence_expired` `licence_withdrawn` `shop_stopped` `shop_restored` |
| `business_id` | text                     | optional, → `businesses`                                                                                                                                                                |
| `order_id`    | text                     | optional, → `orders`                                                                                                                                                                    |
| `licence_id`  | text                     | optional, → `licences`                                                                                                                                                                  |
| `by`          | text                     |                                                                                                                                                                                         |
| `detail`      | text                     | starts as `""`                                                                                                                                                                          |

Indexes:

- `country, at ↓`
- `order_id`
- `business_id, at ↓`

## Orders and offers

### orders

An order. Amounts and rates are fixed when it is placed.

| Column                     | Type                     |                                                                                                                                              |
| -------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | text                     | the key                                                                                                                                      |
| `country`                  | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                                |
| `number`                   | text                     | can’t repeat                                                                                                                                 |
| `customer_id`              | text                     | → `accounts`                                                                                                                                 |
| `business_id`              | text                     | → `businesses`                                                                                                                               |
| `items`                    | jsonb                    | starts as `'[]'::jsonb`                                                                                                                      |
| `subtotal`                 | bigint                   |                                                                                                                                              |
| `delivery_fee`             | bigint                   |                                                                                                                                              |
| `surge`                    | bigint                   | starts as `0`                                                                                                                                |
| `distance_km`              | double precision         | optional                                                                                                                                     |
| `economics_fee`            | bigint                   | optional                                                                                                                                     |
| `economics_rider_pay`      | bigint                   | optional                                                                                                                                     |
| `economics_processing`     | bigint                   | optional                                                                                                                                     |
| `economics_operating`      | bigint                   | optional                                                                                                                                     |
| `economics_margin`         | bigint                   | optional                                                                                                                                     |
| `economics_shortfall`      | bigint                   | optional                                                                                                                                     |
| `economics_minimum_margin` | bigint                   | optional                                                                                                                                     |
| `subsidy_reserved`         | bigint                   | optional                                                                                                                                     |
| `subsidy_used`             | bigint                   | optional                                                                                                                                     |
| `subsidy_budget`           | text                     | optional                                                                                                                                     |
| `service_fee`              | bigint                   | starts as `0`                                                                                                                                |
| `credit`                   | bigint                   | starts as `0`                                                                                                                                |
| `discount`                 | bigint                   |                                                                                                                                              |
| `promotions`               | jsonb                    | starts as `'[]'::jsonb`                                                                                                                      |
| `code`                     | text                     | optional                                                                                                                                     |
| `commission_pct`           | double precision         | starts as `0`                                                                                                                                |
| `commission`               | bigint                   | starts as `0`                                                                                                                                |
| `commission_rule_id`       | text                     | optional, → `commission_rules`                                                                                                               |
| `review`                   | boolean                  | starts as `false`                                                                                                                            |
| `flags`                    | text[]                   | starts as `'{}'::text[]`                                                                                                                     |
| `total`                    | bigint                   |                                                                                                                                              |
| `slot`                     | text                     | `now` `scheduled`, starts as `"now"`                                                                                                         |
| `scheduled_for`            | timestamp with time zone | optional                                                                                                                                     |
| `address_label`            | text                     | optional                                                                                                                                     |
| `address_estate`           | text                     | optional                                                                                                                                     |
| `address_city`             | text                     | optional                                                                                                                                     |
| `address_region`           | text                     | optional                                                                                                                                     |
| `address_street`           | text                     | optional                                                                                                                                     |
| `address_landmark`         | text                     | optional                                                                                                                                     |
| `address_building`         | text                     | optional                                                                                                                                     |
| `address_house`            | text                     | optional                                                                                                                                     |
| `address_directions`       | text                     | optional                                                                                                                                     |
| `address_phone`            | text                     | optional                                                                                                                                     |
| `address_location`         | point                    | optional                                                                                                                                     |
| `recipient_name`           | text                     | optional                                                                                                                                     |
| `recipient_phone`          | text                     | optional                                                                                                                                     |
| `recipient_alt_phone`      | text                     | optional                                                                                                                                     |
| `recipient_gift`           | boolean                  | optional                                                                                                                                     |
| `recipient_message`        | text                     | optional                                                                                                                                     |
| `recipient_show_sender`    | boolean                  | optional                                                                                                                                     |
| `recipient_phone_hash`     | text                     | optional                                                                                                                                     |
| `recipient_version`        | integer                  | optional                                                                                                                                     |
| `recipient_link_hash`      | text                     | optional, can’t repeat                                                                                                                       |
| `instructions`             | text                     | optional                                                                                                                                     |
| `payment_method`           | text                     | `mpesa` `cash` `airtel` `mtn` `telecel` `tigo` `card` `bank` `ussd`                                                                          |
| `payment_status`           | text                     | `unpaid` `processing` `paid` `failed` `refunded`, starts as `"unpaid"`                                                                       |
| `payment_started_at`       | timestamp with time zone | optional                                                                                                                                     |
| `status`                   | text                     | `pending` `accepted` `preparing` `ready` `rider_assigned` `picked_up` `on_the_way` `delivered` `cancelled` `rejected`, starts as `"pending"` |
| `history`                  | jsonb                    | starts as `'[]'::jsonb`                                                                                                                      |
| `delivery_mode`            | text                     | optional, `kiosk_rider` `own_staff` `pickup`                                                                                                 |
| `rider_id`                 | text                     | optional, → `riders`                                                                                                                         |
| `carrier_id`               | text                     | optional, → `staff`                                                                                                                          |
| `id_age`                   | integer                  | optional                                                                                                                                     |
| `id_checked_at`            | timestamp with time zone | optional                                                                                                                                     |
| `delivery_pin_hash`        | text                     | optional                                                                                                                                     |
| `proof_photo_key`          | text                     | optional                                                                                                                                     |
| `fail_reason`              | text                     | optional                                                                                                                                     |
| `close_reason`             | text                     | optional                                                                                                                                     |
| `rating`                   | integer                  | optional                                                                                                                                     |
| `rider_rating`             | integer                  | optional                                                                                                                                     |
| `rated_at`                 | timestamp with time zone | optional                                                                                                                                     |
| `delivered_at`             | timestamp with time zone | optional                                                                                                                                     |
| `client_key`               | text                     | optional                                                                                                                                     |
| `refund_requests`          | integer                  | starts as `0`                                                                                                                                |
| `told`                     | text[]                   | starts as `'{}'::text[]`                                                                                                                     |
| `created_at`               | timestamp with time zone |                                                                                                                                              |
| `updated_at`               | timestamp with time zone |                                                                                                                                              |

Must be true:

- `rating between 1 and 5`
- `rider_rating between 1 and 5`
- `commission_pct between 0 and 100`
- `total = subtotal + delivery_fee + service_fee - discount - credit`
- `subtotal >= 0`
- `delivery_fee >= 0`
- `surge >= 0`
- `economics_fee >= 0`
- `economics_rider_pay >= 0`
- `economics_processing >= 0`
- `economics_operating >= 0`
- `economics_shortfall >= 0`
- `economics_minimum_margin >= 0`
- `subsidy_reserved >= 0`
- `subsidy_used >= 0`
- `service_fee >= 0`
- `credit >= 0`
- `discount >= 0`
- `commission >= 0`
- `total >= 0`

Indexes:

- `recipient_phone_hash, created_at ↓` · only where `recipient_phone_hash is not null`
- `business_id, created_at ↓`
- `customer_id, created_at ↓`
- `rider_id, created_at ↓`
- `country, created_at ↓`
- `status, payment_status, created_at`
- `status, updated_at`
- `delivered_at ↓` · only where `delivered_at is not null`

### addresses

Where someone wants things brought.

| Column       | Type                     |                               |
| ------------ | ------------------------ | ----------------------------- |
| `id`         | text                     | the key                       |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id` | text                     | → `accounts`                  |
| `label`      | text                     |                               |
| `estate`     | text                     |                               |
| `city`       | text                     | optional                      |
| `region`     | text                     | optional                      |
| `street`     | text                     | optional                      |
| `landmark`   | text                     |                               |
| `building`   | text                     | starts as `""`                |
| `house`      | text                     | optional                      |
| `directions` | text                     | optional                      |
| `phone`      | text                     | optional                      |
| `location`   | point                    | optional                      |
| `created_at` | timestamp with time zone |                               |
| `updated_at` | timestamp with time zone |                               |

Indexes:

- `account_id`

### recipients

Someone a buyer sends orders to, and where they are.

| Column         | Type                     |                               |
| -------------- | ------------------------ | ----------------------------- |
| `id`           | text                     | the key                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id`   | text                     | → `accounts`                  |
| `name`         | text                     |                               |
| `phone`        | text                     |                               |
| `alt_phone`    | text                     | optional                      |
| `estate`       | text                     |                               |
| `city`         | text                     | optional                      |
| `region`       | text                     | optional                      |
| `street`       | text                     | optional                      |
| `landmark`     | text                     |                               |
| `building`     | text                     | starts as `""`                |
| `house`        | text                     | optional                      |
| `directions`   | text                     | optional                      |
| `location`     | point                    | optional                      |
| `keep`         | boolean                  | starts as `true`              |
| `last_used_at` | timestamp with time zone | optional                      |
| `created_at`   | timestamp with time zone |                               |
| `updated_at`   | timestamp with time zone |                               |

Indexes:

- `account_id`

### order_changes

Each change to who an order goes to or where, and who made it. Never changed.

**The database refuses any change or deletion.**

| Column     | Type                     |                               |
| ---------- | ------------------------ | ----------------------------- |
| `id`       | text                     | the key                       |
| `country`  | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `order_id` | text                     | → `orders`                    |
| `by`       | text                     |                               |
| `by_kind`  | text                     | `customer` `staff`            |
| `verified` | text                     | `session` `code` `staff`      |
| `changed`  | text                     |                               |
| `before`   | jsonb                    |                               |
| `after`    | jsonb                    |                               |
| `reason`   | text                     | optional                      |
| `at`       | timestamp with time zone |                               |

Indexes:

- `order_id, at ↓`

### order_events

Every step, payment and PIN try of an order, who made it, and how far the rider was. The database writes the steps itself.

**The database refuses any change or deletion.**

| Column     | Type                     |                                                                                                                                     |
| ---------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | text                     | the key                                                                                                                             |
| `country`  | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                       |
| `order_id` | text                     | → `orders`                                                                                                                          |
| `kind`     | text                     | `status` `payment` `arrived` `collected` `pin_right` `pin_wrong` `photo` `handed_over` `not_delivered` `item_missing` `item_answer` |
| `value`    | text                     | optional                                                                                                                            |
| `by_kind`  | text                     | `customer` `business` `rider` `staff` `system`                                                                                      |
| `by`       | text                     | optional                                                                                                                            |
| `metres`   | integer                  | optional                                                                                                                            |
| `at`       | timestamp with time zone |                                                                                                                                     |
| `seq`      | bigserial                |                                                                                                                                     |

Indexes:

- `order_id, at`

### shortages

Something on an order the shop didn’t have, what it offered instead, and what the customer decided. Never changed after that.

| Column        | Type                     |                                                                           |
| ------------- | ------------------------ | ------------------------------------------------------------------------- |
| `id`          | text                     | the key                                                                   |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                             |
| `order_id`    | text                     | → `orders`                                                                |
| `line`        | integer                  |                                                                           |
| `product_id`  | text                     |                                                                           |
| `name`        | text                     |                                                                           |
| `qty`         | integer                  |                                                                           |
| `unit_price`  | bigint                   |                                                                           |
| `offer_id`    | text                     | optional                                                                  |
| `offer_name`  | text                     | optional                                                                  |
| `offer_price` | bigint                   | optional                                                                  |
| `off_left`    | bigint                   |                                                                           |
| `off_swapped` | bigint                   | optional                                                                  |
| `status`      | text                     | `asked` `left_out` `swapped` `cancelled` `withdrawn`, starts as `"asked"` |
| `off`         | bigint                   | starts as `0`                                                             |
| `asked_by`    | text                     | → `accounts`                                                              |
| `answered_at` | timestamp with time zone | optional                                                                  |
| `created_at`  | timestamp with time zone |                                                                           |
| `updated_at`  | timestamp with time zone |                                                                           |

Must be true:

- `qty > 0`
- `status <> 'swapped' or offer_id is not null`
- `offer_price <= unit_price`
- `(status = 'asked') = (answered_at is null)`
- `off = case status when 'left_out' then off_left when 'swapped' then off_swapped else 0 end`
- `unit_price >= 0`
- `offer_price >= 0`
- `off_left >= 0`
- `off_swapped >= 0`
- `off >= 0`

Indexes:

- `order_id, line` · **can’t repeat** · only where `status <> 'withdrawn'`

### recipient_notices

Each SMS KIOSK owed somebody who receives an order, and whether it went.

| Column     | Type                     |                                                                |
| ---------- | ------------------------ | -------------------------------------------------------------- |
| `id`       | text                     | the key                                                        |
| `country`  | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                  |
| `order_id` | text                     | → `orders`                                                     |
| `kind`     | text                     | `sent_to_you` `on_the_way` `delivered` `cancelled` `withdrawn` |
| `version`  | integer                  |                                                                |
| `sent`     | boolean                  |                                                                |
| `at`       | timestamp with time zone |                                                                |

Must be true:

- `version >= 1`

Indexes:

- `order_id, at`

### group_baskets

A basket several people fill.

Rows are deleted at `expires_at`.

| Column        | Type                     |                                     |
| ------------- | ------------------------ | ----------------------------------- |
| `id`          | text                     | the key                             |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`       |
| `code`        | text                     | can’t repeat                        |
| `host_id`     | text                     | → `accounts`                        |
| `business_id` | text                     | → `businesses`                      |
| `status`      | text                     | `open` `closed`, starts as `"open"` |
| `people`      | jsonb                    | starts as `'[]'::jsonb`             |
| `expires_at`  | timestamp with time zone |                                     |
| `created_at`  | timestamp with time zone |                                     |
| `updated_at`  | timestamp with time zone |                                     |

### promotions

An offer, with or without a code. Without a business it is KIOSK’s.

| Column             | Type                     |                                                 |
| ------------------ | ------------------------ | ----------------------------------------------- |
| `id`               | text                     | the key                                         |
| `country`          | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                   |
| `business_id`      | text                     | optional, → `businesses`                        |
| `name`             | text                     |                                                 |
| `code`             | text                     | optional                                        |
| `type`             | text                     | `percent` `fixed` `bogo` `deal` `free_delivery` |
| `value`            | double precision         | starts as `0`                                   |
| `product_ids`      | text[]                   | starts as `'{}'::text[]`                        |
| `min_spend`        | bigint                   | starts as `0`                                   |
| `estates`          | text[]                   | starts as `'{}'::text[]`                        |
| `first_order_only` | boolean                  | starts as `false`                               |
| `starts_at`        | timestamp with time zone |                                                 |
| `ends_at`          | timestamp with time zone |                                                 |
| `active`           | boolean                  | starts as `true`                                |
| `budget`           | bigint                   | optional                                        |
| `max_discount`     | bigint                   | optional                                        |
| `max_uses`         | integer                  | optional                                        |
| `per_customer`     | integer                  | optional                                        |
| `spent`            | bigint                   | starts as `0`                                   |
| `redemptions`      | integer                  | starts as `0`                                   |
| `created_at`       | timestamp with time zone |                                                 |
| `updated_at`       | timestamp with time zone |                                                 |

Must be true:

- `value >= 0`
- `redemptions >= 0`
- `spent <= budget`
- `min_spend >= 0`
- `budget >= 0`
- `max_discount >= 0`
- `spent >= 0`

Indexes:

- `country, code` · **can’t repeat** · only where `active`
- `business_id, active`

### promotion_uses

Who used a code, as a keyed hash that outlives the account.

| Column         | Type                     |                               |
| -------------- | ------------------------ | ----------------------------- |
| `id`           | text                     | the key                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `promotion_id` | text                     | → `promotions`                |
| `phone_hash`   | text                     |                               |
| `order_id`     | text                     | → `orders`                    |
| `created_at`   | timestamp with time zone |                               |
| `updated_at`   | timestamp with time zone |                               |

## Riders and delivery

### riders

A rider: vehicle, status, last place and the cash they hold.

| Column            | Type                     |                                                         |
| ----------------- | ------------------------ | ------------------------------------------------------- |
| `id`              | text                     | the key                                                 |
| `country`         | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                           |
| `account_id`      | text                     | can’t repeat, → `accounts`                              |
| `vehicle`         | text                     | `motorbike` `bicycle` `on_foot` `tuktuk` `car` `van`    |
| `plate`           | text                     | optional                                                |
| `estate`          | text                     |                                                         |
| `status`          | text                     | `offline` `online` `on_delivery`, starts as `"offline"` |
| `last_location`   | point                    | optional                                                |
| `last_seen_at`    | timestamp with time zone | optional                                                |
| `rating`          | double precision         | optional                                                |
| `rating_count`    | integer                  | starts as `0`                                           |
| `on_time_pct`     | double precision         | optional                                                |
| `cash_in_hand`    | bigint                   | starts as `0`                                           |
| `suspended`       | boolean                  | starts as `false`                                       |
| `drops`           | integer                  | starts as `0`                                           |
| `late_drops`      | integer                  | starts as `0`                                           |
| `documents`       | jsonb                    | starts as `'[]'::jsonb`                                 |
| `emergency_name`  | text                     | optional                                                |
| `emergency_phone` | text                     | optional                                                |
| `areas`           | text[]                   | starts as `'{}'::text[]`                                |
| `pay_phone`       | text                     | optional                                                |
| `payout_hold`     | boolean                  | starts as `false`                                       |
| `created_at`      | timestamp with time zone |                                                         |
| `updated_at`      | timestamp with time zone |                                                         |

Must be true:

- `rating between 0 and 5`
- `on_time_pct between 0 and 100`
- `cash_in_hand >= 0`

Indexes:

- `country, status, last_seen_at`

### jobs

One trip: a pickup and up to three deliveries.

| Column          | Type                     |                                                                                 |
| --------------- | ------------------------ | ------------------------------------------------------------------------------- |
| `id`            | text                     | the key                                                                         |
| `country`       | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                   |
| `business_id`   | text                     | → `businesses`                                                                  |
| `pickup`        | point                    |                                                                                 |
| `estate`        | text                     |                                                                                 |
| `drops`         | jsonb                    | starts as `'[]'::jsonb`                                                         |
| `distance_km`   | double precision         |                                                                                 |
| `earnings`      | bigint                   |                                                                                 |
| `earning_lines` | jsonb                    | starts as `'[]'::jsonb`                                                         |
| `status`        | text                     | `offered` `accepted` `picked_up` `completed` `cancelled`, starts as `"offered"` |
| `rider_id`      | text                     | optional, → `riders`                                                            |
| `declined_by`   | text[]                   | starts as `'{}'::text[]`                                                        |
| `accepted_at`   | timestamp with time zone | optional                                                                        |
| `arrived_at`    | timestamp with time zone | optional                                                                        |
| `picked_up_at`  | timestamp with time zone | optional                                                                        |
| `finished_at`   | timestamp with time zone | optional                                                                        |
| `review`        | boolean                  | starts as `false`                                                               |
| `created_at`    | timestamp with time zone |                                                                                 |
| `updated_at`    | timestamp with time zone |                                                                                 |

Must be true:

- `distance_km >= 0`
- `earnings >= 0`

Indexes:

- `rider_id` · **can’t repeat** · only where `status in ('accepted', 'picked_up')`
- `business_id`
- `status, created_at`
- `rider_id, created_at ↓`
- `drops` · gin

### location_pings

The way a rider went on one trip.

Rows are deleted 30 days after `at`.

| Column      | Type                     |                   |
| ----------- | ------------------------ | ----------------- |
| `id`        | text                     | the key           |
| `rider_id`  | text                     | → `riders`        |
| `job_id`    | text                     | → `jobs`          |
| `location`  | point                    |                   |
| `simulated` | boolean                  | starts as `false` |
| `at`        | timestamp with time zone |                   |

Indexes:

- `job_id, at`
- `at`

### rider_shifts

When a rider went online and offline.

Rows are deleted 180 days after `at`.

| Column     | Type                     |                                  |
| ---------- | ------------------------ | -------------------------------- |
| `id`       | text                     | the key                          |
| `rider_id` | text                     | → `riders`                       |
| `status`   | text                     | `offline` `online` `on_delivery` |
| `at`       | timestamp with time zone |                                  |

Indexes:

- `rider_id, at ↓`
- `at`

### zones

A neighbourhood KIOSK delivers to, with its edges on the map.

| Column         | Type                     |                               |
| -------------- | ------------------------ | ----------------------------- |
| `id`           | text                     | the key                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `estate`       | text                     |                               |
| `city`         | text                     | starts as `"Mombasa"`         |
| `region`       | text                     | starts as `"Mombasa"`         |
| `centre`       | double precision[]       | optional                      |
| `polygon`      | jsonb                    |                               |
| `delivery_fee` | bigint                   |                               |
| `active`       | boolean                  | starts as `true`              |
| `created_at`   | timestamp with time zone |                               |
| `updated_at`   | timestamp with time zone |                               |

Must be true:

- `delivery_fee >= 0`

## Money

### payments

Money asked for. Confirmed only after KIOSK asks the provider itself.

| Column                | Type                     |                                                                                          |
| --------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `id`                  | text                     | the key                                                                                  |
| `country`             | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                            |
| `order_id`            | text                     | optional, → `orders`                                                                     |
| `rider_id`            | text                     | optional, → `riders`                                                                     |
| `provider`            | text                     | `mpesa` `airtel` `mtn` `paystack`, starts as `"mpesa"`                                   |
| `method`              | text                     | `mpesa` `cash` `airtel` `mtn` `telecel` `tigo` `card` `bank` `ussd`, starts as `"mpesa"` |
| `currency`            | text                     | `KES` `UGX` `TZS` `RWF` `GHS` `NGN`                                                      |
| `phone`               | text                     | optional                                                                                 |
| `amount`              | bigint                   |                                                                                          |
| `checkout_request_id` | text                     | can’t repeat                                                                             |
| `checkout_url`        | text                     | optional                                                                                 |
| `merchant_request_id` | text                     | optional                                                                                 |
| `mpesa_receipt`       | text                     | optional, can’t repeat                                                                   |
| `status`              | text                     | `pending` `confirmed` `failed` `expired`, starts as `"pending"`                          |
| `result_code`         | text                     | optional                                                                                 |
| `raw_callback`        | jsonb                    | optional                                                                                 |
| `verified_at`         | timestamp with time zone | optional                                                                                 |
| `last_checked_at`     | timestamp with time zone | optional                                                                                 |
| `returned`            | boolean                  | optional                                                                                 |
| `simulated`           | boolean                  | starts as `false`                                                                        |
| `simulated_outcome`   | text                     | optional, `paid` `wrong_pin`                                                             |
| `created_at`          | timestamp with time zone |                                                                                          |
| `updated_at`          | timestamp with time zone |                                                                                          |

Must be true:

- `amount >= 0`

Indexes:

- `order_id` · **can’t repeat** · only where `status = 'pending'`
- `order_id, created_at ↓`
- `rider_id, created_at ↓`
- `status, created_at`
- `country, created_at ↓`

### refunds

Money to give back, who bears it and who decided.

| Column            | Type                     |                                                                           |
| ----------------- | ------------------------ | ------------------------------------------------------------------------- |
| `id`              | text                     | the key                                                                   |
| `country`         | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                             |
| `order_id`        | text                     | → `orders`                                                                |
| `amount`          | bigint                   |                                                                           |
| `reason`          | text                     |                                                                           |
| `status`          | text                     | `requested` `approved` `declined` `paid`, starts as `"requested"`         |
| `kind`            | text                     | `complaint` `cancelled` `overpayment` `left_out`, starts as `"complaint"` |
| `borne_by`        | text                     | optional, `business` `kiosk`                                              |
| `business_view`   | text                     | optional, `agrees` `disagrees`                                            |
| `business_part`   | bigint                   | starts as `0`                                                             |
| `commission_back` | bigint                   | starts as `0`                                                             |
| `asked_by`        | text                     | optional, → `admin_users`                                                 |
| `decided_by`      | text                     | optional, → `admin_users`                                                 |
| `note`            | text                     | optional                                                                  |
| `created_at`      | timestamp with time zone |                                                                           |
| `updated_at`      | timestamp with time zone |                                                                           |

Must be true:

- `amount >= 0`
- `business_part >= 0`
- `commission_back >= 0`

Indexes:

- `order_id`
- `status, created_at ↓`

### ledger_entries

The books: each row moves one amount from a credit account to a debit account.

**The database refuses any change or deletion.**

| Column        | Type                     |                                            |
| ------------- | ------------------------ | ------------------------------------------ |
| `id`          | text                     | the key                                    |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`              |
| `key`         | text                     | can’t repeat                               |
| `type`        | text                     | one of 20 values                           |
| `debit`       | text                     | one of 29 values                           |
| `credit`      | text                     | one of 29 values                           |
| `amount`      | bigint                   |                                            |
| `currency`    | text                     | `KES` `UGX` `TZS` `RWF` `GHS` `NGN`        |
| `status`      | text                     | `posted`, starts as `"posted"`             |
| `at`          | timestamp with time zone |                                            |
| `actor`       | text                     |                                            |
| `reference`   | text                     |                                            |
| `order_id`    | text                     | optional, → `orders`                       |
| `business_id` | text                     | optional, → `businesses`                   |
| `rider_id`    | text                     | optional, → `riders`                       |
| `account_id`  | text                     | optional, → `accounts`                     |
| `reverses`    | text                     | optional, can’t repeat, → `ledger_entries` |
| `simulated`   | boolean                  | starts as `false`                          |
| `meta`        | jsonb                    | optional                                   |

Must be true:

- `amount > 0`
- `debit <> credit`
- `amount >= 0`

Indexes:

- `country, at ↓`
- `business_id, at ↓`
- `rider_id, at ↓`
- `order_id`
- `debit`
- `credit`

### payouts

Money on its way to a business, a rider or a customer.

| Column            | Type                     |                                                                                  |
| ----------------- | ------------------------ | -------------------------------------------------------------------------------- |
| `id`              | text                     | the key                                                                          |
| `country`         | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                    |
| `payee_type`      | text                     | `business` `rider` `customer`                                                    |
| `payee_id`        | text                     |                                                                                  |
| `refund_id`       | text                     | optional, can’t repeat, → `refunds`                                              |
| `payment_id`      | text                     | optional, can’t repeat, → `payments`                                             |
| `period_from`     | timestamp with time zone | optional                                                                         |
| `period_to`       | timestamp with time zone |                                                                                  |
| `gross`           | bigint                   |                                                                                  |
| `deductions`      | bigint                   | starts as `0`                                                                    |
| `net`             | bigint                   |                                                                                  |
| `channel`         | text                     | `b2c` `till` `paybill`                                                           |
| `provider`        | text                     | `mpesa` `airtel` `mtn` `paystack` `bank`, starts as `"mpesa"`                    |
| `currency`        | text                     | `KES` `UGX` `TZS` `RWF` `GHS` `NGN`                                              |
| `destination`     | text                     |                                                                                  |
| `status`          | text                     | `waiting` `sending` `unknown` `failed` `paid` `cancelled`, starts as `"waiting"` |
| `prepared_by`     | text                     |                                                                                  |
| `approved_by`     | text                     | optional                                                                         |
| `request_id`      | text                     | optional                                                                         |
| `conversation_id` | text                     | optional                                                                         |
| `mpesa_ref`       | text                     | optional, can’t repeat                                                           |
| `failure`         | text                     | optional                                                                         |
| `attempts`        | integer                  | starts as `0`                                                                    |
| `sent_at`         | timestamp with time zone | optional                                                                         |
| `paid_at`         | timestamp with time zone | optional                                                                         |
| `simulated`       | boolean                  | starts as `false`                                                                |
| `created_at`      | timestamp with time zone |                                                                                  |
| `updated_at`      | timestamp with time zone |                                                                                  |

Must be true:

- `net > 0`
- `net = gross - deductions`
- `gross >= 0`
- `deductions >= 0`
- `net >= 0`

Indexes:

- `payee_id` · **can’t repeat** · only where `status in ('waiting', 'sending', 'unknown', 'failed') and payee_type in ('business', 'rider')`
- `request_id`
- `status, created_at ↓`
- `payee_type, payee_id, created_at ↓`

### commission_rules

A commission rate, from a date.

**The database refuses any change or deletion.**

| Column           | Type                     |                                                  |
| ---------------- | ------------------------ | ------------------------------------------------ |
| `id`             | text                     | the key                                          |
| `country`        | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                    |
| `category`       | text                     | optional, → `categories`                         |
| `business_id`    | text                     | optional, → `businesses`                         |
| `pct`            | double precision         |                                                  |
| `kind`           | text                     | `standard` `promotional`, starts as `"standard"` |
| `effective_from` | timestamp with time zone |                                                  |
| `effective_to`   | timestamp with time zone | optional                                         |
| `note`           | text                     | optional                                         |
| `by`             | text                     |                                                  |
| `created_at`     | timestamp with time zone |                                                  |

Must be true:

- `pct between 0 and 100`

Indexes:

- `effective_from ↓, id ↓`

### campaigns

A paid placement. Off at launch.

| Column        | Type                     |                                                                       |
| ------------- | ------------------------ | --------------------------------------------------------------------- |
| `id`          | text                     | the key                                                               |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                         |
| `business_id` | text                     | → `businesses`                                                        |
| `product_id`  | text                     | optional, → `products`, emptied with it                               |
| `placement`   | text                     | `featured_store` `search` `featured_product` `home_banner` `category` |
| `title`       | text                     |                                                                       |
| `starts_at`   | timestamp with time zone |                                                                       |
| `ends_at`     | timestamp with time zone |                                                                       |
| `budget`      | bigint                   |                                                                       |
| `status`      | text                     | `review` `approved` `refused` `stopped`, starts as `"review"`         |
| `note`        | text                     | optional                                                              |
| `impressions` | integer                  | starts as `0`                                                         |
| `clicks`      | integer                  | starts as `0`                                                         |
| `settled`     | boolean                  | starts as `false`                                                     |
| `created_at`  | timestamp with time zone |                                                                       |
| `updated_at`  | timestamp with time zone |                                                                       |

Must be true:

- `budget > 0`
- `budget >= 0`

Indexes:

- `business_id`
- `status, placement, starts_at, ends_at`

### ad_events

Who saw or tapped an advert, as a keyed hash. Off at launch.

Rows are deleted 7 days after `at`.

| Column | Type                     |              |
| ------ | ------------------------ | ------------ |
| `id`   | text                     | the key      |
| `key`  | text                     | can’t repeat |
| `at`   | timestamp with time zone |              |

Indexes:

- `at`

### subscriptions

The plan a business is on. Off at launch.

| Column        | Type                     |                                                        |
| ------------- | ------------------------ | ------------------------------------------------------ |
| `id`          | text                     | the key                                                |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                          |
| `business_id` | text                     | can’t repeat, → `businesses`                           |
| `plan`        | text                     | `free` `growth` `pro` `enterprise`, starts as `"free"` |
| `price`       | bigint                   | starts as `0`                                          |
| `renews_at`   | timestamp with time zone | optional                                               |
| `status`      | text                     | `active` `cancelling`, starts as `"active"`            |
| `created_at`  | timestamp with time zone |                                                        |
| `updated_at`  | timestamp with time zone |                                                        |

Must be true:

- `price >= 0`

## Rewards

### credit_moves

Every change to KIOSK credit.

**The database refuses any change or deletion.**

| Column       | Type                     |                                                    |
| ------------ | ------------------------ | -------------------------------------------------- |
| `id`         | text                     | the key                                            |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                      |
| `key`        | text                     | can’t repeat                                       |
| `account_id` | text                     | → `accounts`                                       |
| `change`     | bigint                   |                                                    |
| `kind`       | text                     | `referral` `loyalty` `order` `returned` `goodwill` |
| `order_id`   | text                     | optional, → `orders`                               |
| `created_at` | timestamp with time zone |                                                    |

Indexes:

- `account_id`

### point_lots

Points from one order, used oldest first.

| Column       | Type                     |                               |
| ------------ | ------------------------ | ----------------------------- |
| `id`         | text                     | the key                       |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id` | text                     | → `accounts`                  |
| `order_id`   | text                     | can’t repeat, → `orders`      |
| `earned`     | integer                  |                               |
| `remaining`  | integer                  |                               |
| `expires_at` | timestamp with time zone |                               |
| `created_at` | timestamp with time zone |                               |
| `updated_at` | timestamp with time zone |                               |

Must be true:

- `earned > 0`
- `remaining between 0 and earned`

Indexes:

- `account_id, expires_at`

### point_moves

Every change to points.

**The database refuses any change or deletion.**

| Column       | Type                     |                                          |
| ------------ | ------------------------ | ---------------------------------------- |
| `id`         | text                     | the key                                  |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`            |
| `account_id` | text                     | → `accounts`                             |
| `change`     | integer                  |                                          |
| `kind`       | text                     | `earned` `redeemed` `expired` `refunded` |
| `order_id`   | text                     | optional, → `orders`                     |
| `created_at` | timestamp with time zone |                                          |

Indexes:

- `account_id`

### referrals

Who invited whom.

| Column        | Type                     |                                                              |
| ------------- | ------------------------ | ------------------------------------------------------------ |
| `id`          | text                     | the key                                                      |
| `country`     | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                |
| `referrer_id` | text                     | → `accounts`                                                 |
| `friend_id`   | text                     | can’t repeat, → `accounts`                                   |
| `phone_hash`  | text                     | can’t repeat                                                 |
| `status`      | text                     | `waiting` `rewarded` `held` `refused`, starts as `"waiting"` |
| `reason`      | text                     | optional                                                     |
| `order_id`    | text                     | optional, → `orders`                                         |
| `rewarded_at` | timestamp with time zone | optional                                                     |
| `created_at`  | timestamp with time zone |                                                              |
| `updated_at`  | timestamp with time zone |                                                              |

Must be true:

- `referrer_id <> friend_id`

Indexes:

- `referrer_id`

## Running the platform

### config_versions

Fees, pay, limits and languages, by version.

**The database refuses any change or deletion.**

| Column           | Type                     |                               |
| ---------------- | ------------------------ | ----------------------------- |
| `id`             | text                     | the key                       |
| `country`        | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `key`            | text                     | one of 22 values              |
| `value`          | jsonb                    |                               |
| `effective_from` | timestamp with time zone |                               |
| `note`           | text                     | optional                      |
| `by`             | text                     |                               |
| `created_at`     | timestamp with time zone |                               |

Indexes:

- `country, key, effective_from ↓, id ↓`

### config_drafts

A setting someone is still working on. It changes nothing.

| Column           | Type                     |                               |
| ---------------- | ------------------------ | ----------------------------- |
| `id`             | text                     | the key                       |
| `country`        | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `key`            | text                     |                               |
| `value`          | jsonb                    |                               |
| `effective_from` | timestamp with time zone | optional                      |
| `reason`         | text                     | starts as `""`                |
| `by`             | text                     |                               |
| `created_at`     | timestamp with time zone |                               |
| `updated_at`     | timestamp with time zone |                               |

Indexes:

- `key`

### countries

Which countries are open, and who signed each check.

| Column       | Type                     |                                        |
| ------------ | ------------------------ | -------------------------------------- |
| `id`         | text                     | the key, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `open`       | boolean                  | starts as `false`                      |
| `checks`     | jsonb                    | starts as `'[]'::jsonb`                |
| `opened_at`  | timestamp with time zone | optional                               |
| `opened_by`  | text                     | optional                               |
| `created_at` | timestamp with time zone |                                        |
| `updated_at` | timestamp with time zone |                                        |

### counters

Order numbers, scheduled runs and the subsidy budget used.

| Column  | Type   |         |
| ------- | ------ | ------- |
| `id`    | text   | the key |
| `value` | bigint |         |

### notices

A message to one person, kept to read in the app.

Rows are deleted 180 days after `created_at`.

| Column       | Type                     |                               |
| ------------ | ------------------------ | ----------------------------- |
| `id`         | text                     | the key                       |
| `country`    | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `account_id` | text                     | → `accounts`                  |
| `app`        | text                     | `customer` `business` `rider` |
| `title`      | text                     |                               |
| `body`       | text                     |                               |
| `path`       | text                     | optional                      |
| `read_at`    | timestamp with time zone | optional                      |
| `created_at` | timestamp with time zone |                               |

Indexes:

- `account_id, app, created_at ↓`
- `created_at`

### tickets

A question, a dispute, an appeal or an SOS, and how it was decided.

| Column           | Type                     |                                                                                                           |
| ---------------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `id`             | text                     | the key                                                                                                   |
| `country`        | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                             |
| `account_id`     | text                     | → `accounts`                                                                                              |
| `order_id`       | text                     | optional, → `orders`                                                                                      |
| `message`        | text                     |                                                                                                           |
| `kind`           | text                     | `support` `dispute` `safety` `appeal`, starts as `"support"`                                              |
| `role`           | text                     | `customer` `business` `rider`, starts as `"customer"`                                                     |
| `status`         | text                     | `open` `resolved`, starts as `"open"`                                                                     |
| `outcome`        | text                     | optional                                                                                                  |
| `owner`          | text                     | optional                                                                                                  |
| `reply`          | text                     | optional                                                                                                  |
| `resolved_by`    | text                     | optional                                                                                                  |
| `stage`          | text                     | `open` `pending` `escalated`, starts as `"open"`                                                          |
| `priority`       | text                     | `urgent` `high` `normal` `low`, starts as `"normal"`                                                      |
| `topic`          | text                     | optional, `delivery` `payment` `refund` `quality` `account` `business_tools` `rider_pay` `safety` `other` |
| `owner_id`       | text                     | optional, → `admin_users`                                                                                 |
| `first_reply_at` | timestamp with time zone | optional                                                                                                  |
| `resolved_at`    | timestamp with time zone | optional                                                                                                  |
| `reopened`       | integer                  | starts as `0`                                                                                             |
| `reference`      | text                     | optional, can’t repeat                                                                                    |
| `category`       | text                     | optional, one of 16 values                                                                                |
| `side_of`        | text                     | optional, → `tickets`                                                                                     |
| `appeal_about`   | text                     | optional, `dispute` `limits` `suspension`                                                                 |
| `appeal_of`      | text                     | optional, → `tickets`                                                                                     |
| `made_by`        | text                     | optional, → `admin_users`                                                                                 |
| `decision`       | text                     | optional, `upheld` `partly` `not_upheld` `withdrawn` `no_finding` `not_recorded`                          |
| `at_fault`       | text                     | optional, `customer` `business` `rider` `kiosk` `nobody`                                                  |
| `decided_by`     | text                     | optional, → `admin_users`                                                                                 |
| `created_at`     | timestamp with time zone |                                                                                                           |
| `updated_at`     | timestamp with time zone |                                                                                                           |

Must be true:

- `(kind = 'appeal') = (appeal_about is not null)`
- `(appeal_about is not distinct from 'dispute') = (appeal_of is not null)`
- `kind <> 'appeal' or made_by is null or decided_by is null or made_by <> decided_by`

Indexes:

- `account_id, order_id, category` · **can’t repeat** · only where `kind = 'dispute' and status = 'open' and side_of is null`
- `appeal_of` · **can’t repeat**
- `account_id, role, appeal_about` · **can’t repeat** · only where `kind = 'appeal' and status = 'open' and appeal_of is null`
- `side_of`
- `account_id`
- `order_id`
- `status, created_at ↓`
- `owner_id`

### ticket_files

Photos and papers sent as evidence. Never changed.

**The database refuses any change or deletion.**

| Column         | Type                     |                               |
| -------------- | ------------------------ | ----------------------------- |
| `id`           | text                     | the key                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG` |
| `ticket_id`    | text                     | → `tickets`                   |
| `file_key`     | text                     | can’t repeat                  |
| `content_type` | text                     |                               |
| `at`           | timestamp with time zone |                               |

Indexes:

- `ticket_id, at`

### contacts

A call or message from staff to someone, and how it went.

Rows are deleted 730 days after `at`.

| Column         | Type                     |                                                                   |
| -------------- | ------------------------ | ----------------------------------------------------------------- |
| `id`           | text                     | the key                                                           |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                     |
| `account_id`   | text                     | → `accounts`                                                      |
| `subject_kind` | text                     | `customer` `business` `rider`                                     |
| `subject_id`   | text                     |                                                                   |
| `channel`      | text                     | `call` `sms` `whatsapp` `email` `visit`                           |
| `outcome`      | text                     | `reached` `no_answer` `call_back` `wrong_number` `not_interested` |
| `note`         | text                     |                                                                   |
| `by`           | text                     |                                                                   |
| `at`           | timestamp with time zone |                                                                   |

Indexes:

- `subject_kind, subject_id, at ↓`
- `account_id, at ↓`

### ticket_events

Notes, replies and moves on a ticket.

**The database refuses any change or deletion.**

| Column      | Type                     |                                                                                                                   |
| ----------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `id`        | text                     | the key                                                                                                           |
| `ticket_id` | text                     | → `tickets`                                                                                                       |
| `kind`      | text                     | `reply` `note` `assigned` `priority` `topic` `stage` `dispute` `resolved` `reopened` `message` `evidence` `asked` |
| `text`      | text                     |                                                                                                                   |
| `by`        | text                     |                                                                                                                   |
| `at`        | timestamp with time zone |                                                                                                                   |

Indexes:

- `ticket_id, at`

### risk_assessments

Who the warning signs point at, why, and what a person made of it.

| Column         | Type                     |                                               |
| -------------- | ------------------------ | --------------------------------------------- |
| `id`           | text                     | the key                                       |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                 |
| `subject_kind` | text                     | `customer` `business` `rider` `staff`         |
| `subject_id`   | text                     |                                               |
| `score`        | integer                  |                                               |
| `signs`        | jsonb                    | starts as `'[]'::jsonb`                       |
| `seen_at`      | timestamp with time zone |                                               |
| `outcome`      | text                     | optional, `innocent` `watching` `case_opened` |
| `note`         | text                     | optional                                      |
| `case_id`      | text                     | optional, → `cases`                           |
| `reviewed_by`  | text                     | optional, → `admin_users`                     |
| `reviewed_at`  | timestamp with time zone | optional                                      |
| `created_at`   | timestamp with time zone |                                               |
| `updated_at`   | timestamp with time zone |                                               |

Must be true:

- `score between 0 and 100`
- `(outcome is null) = (reviewed_by is null) and (outcome is null) = (reviewed_at is null)`
- `outcome is null or note is not null`
- `subject_kind <> 'staff' or reviewed_by is null or reviewed_by <> subject_id`

Indexes:

- `subject_kind, subject_id` · **can’t repeat** · only where `outcome is null`
- `score ↓`
- `subject_kind, subject_id, created_at ↓`

### cases

Something staff are looking into: a report or a signal, not proof.

| Column         | Type                     |                                                                                                                                                                     |
| -------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | text                     | the key                                                                                                                                                             |
| `country`      | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                                                                       |
| `number`       | text                     | can’t repeat                                                                                                                                                        |
| `kind`         | text                     | `customer_report` `business_complaint` `rider_complaint` `fraud` `suspicious_payment` `disputed_order` `abuse` `fake_business` `unsafe_product` `incident` `misuse` |
| `title`        | text                     |                                                                                                                                                                     |
| `summary`      | text                     |                                                                                                                                                                     |
| `subject_kind` | text                     | one of 19 values                                                                                                                                                    |
| `subject_id`   | text                     |                                                                                                                                                                     |
| `order_id`     | text                     | optional, → `orders`                                                                                                                                                |
| `ticket_id`    | text                     | optional, → `tickets`                                                                                                                                               |
| `priority`     | text                     | `urgent` `high` `normal` `low`, starts as `"normal"`                                                                                                                |
| `status`       | text                     | `open` `investigating` `escalated` `closed`, starts as `"open"`                                                                                                     |
| `owner_id`     | text                     | optional, → `admin_users`                                                                                                                                           |
| `opened_by`    | text                     |                                                                                                                                                                     |
| `outcome`      | text                     | optional, `no_action` `warned` `restricted` `suspended` `closed_for_good` `refunded` `referred`                                                                     |
| `decision`     | text                     | optional                                                                                                                                                            |
| `closed_by`    | text                     | optional                                                                                                                                                            |
| `closed_at`    | timestamp with time zone | optional                                                                                                                                                            |
| `created_at`   | timestamp with time zone |                                                                                                                                                                     |
| `updated_at`   | timestamp with time zone |                                                                                                                                                                     |

Must be true:

- `(status = 'closed') = (outcome is not null)`

Indexes:

- `status, created_at ↓`
- `subject_kind, subject_id`
- `order_id`

### case_events

Evidence, notes and decisions on a case.

**The database refuses any change or deletion.**

| Column      | Type                     |                                                                                    |
| ----------- | ------------------------ | ---------------------------------------------------------------------------------- |
| `id`        | text                     | the key                                                                            |
| `case_id`   | text                     | → `cases`                                                                          |
| `kind`      | text                     | `opened` `note` `evidence` `assigned` `status` `restriction` `decision` `reopened` |
| `text`      | text                     |                                                                                    |
| `link_kind` | text                     | optional, one of 19 values                                                         |
| `link_id`   | text                     | optional                                                                           |
| `by`        | text                     |                                                                                    |
| `at`        | timestamp with time zone |                                                                                    |

Indexes:

- `case_id, at`

### incidents

A problem that needs a person. Opens and closes itself.

Rows are deleted 90 days after `closed_at`.

| Column      | Type                     |                      |
| ----------- | ------------------------ | -------------------- |
| `id`        | text                     | the key              |
| `key`       | text                     |                      |
| `level`     | text                     | `critical` `warning` |
| `title`     | text                     |                      |
| `detail`    | text                     |                      |
| `section`   | text                     | one of 27 values     |
| `open`      | boolean                  | starts as `true`     |
| `opened_at` | timestamp with time zone |                      |
| `closed_at` | timestamp with time zone | optional             |
| `told_at`   | timestamp with time zone | optional             |

Indexes:

- `key` · **can’t repeat** · only where `open`
- `opened_at ↓`

### faults

An unexpected error, with personal details taken out.

Rows are deleted 14 days after `at`.

| Column       | Type                     |                                                             |
| ------------ | ------------------------ | ----------------------------------------------------------- |
| `id`         | text                     | the key                                                     |
| `kind`       | text                     | `server` `job` `mpesa` `money` `sms` `push` `app` `console` |
| `message`    | text                     |                                                             |
| `detail`     | text                     | optional                                                    |
| `request_id` | text                     | optional                                                    |
| `version`    | text                     | optional                                                    |
| `at`         | timestamp with time zone |                                                             |

Indexes:

- `kind, at ↓`

### app_starts

How apps started each day, by version. Counts only.

Rows are deleted 90 days after `day`.

| Column     | Type                     |                                         |
| ---------- | ------------------------ | --------------------------------------- |
| `id`       | text                     | the key                                 |
| `day`      | timestamp with time zone |                                         |
| `app`      | text                     | optional, `customer` `business` `rider` |
| `platform` | text                     | `android` `ios`                         |
| `version`  | text                     |                                         |
| `starts`   | integer                  | starts as `0`                           |
| `broke`    | integer                  | starts as `0`                           |
| `timed`    | integer                  | starts as `0`                           |
| `within3s` | integer                  | starts as `0`                           |
| `requests` | integer                  | starts as `0`                           |
| `failures` | integer                  | starts as `0`                           |

### releases

Each version of the API that has run.

| Column       | Type                     |         |
| ------------ | ------------------------ | ------- |
| `id`         | text                     | the key |
| `started_at` | timestamp with time zone |         |

### message_templates

Words for a message, kept to use again.

| Column       | Type                     |                                               |
| ------------ | ------------------------ | --------------------------------------------- |
| `id`         | text                     | the key                                       |
| `name`       | text                     | can’t repeat                                  |
| `kind`       | text                     | `promotion` `announcement` `service` `outage` |
| `texts`      | jsonb                    |                                               |
| `by`         | text                     |                                               |
| `created_at` | timestamp with time zone |                                               |
| `updated_at` | timestamp with time zone |                                               |

### broadcasts

A message to many people, and who agreed to it.

| Column          | Type                     |                                                                                 |
| --------------- | ------------------------ | ------------------------------------------------------------------------------- |
| `id`            | text                     | the key                                                                         |
| `country`       | text                     | `KE` `UG` `TZ` `RW` `GH` `NG`                                                   |
| `kind`          | text                     | `promotion` `announcement` `service` `outage`                                   |
| `audience`      | jsonb                    |                                                                                 |
| `texts`         | jsonb                    |                                                                                 |
| `sms`           | boolean                  | starts as `false`                                                               |
| `status`        | text                     | `draft` `waiting` `scheduled` `sending` `sent` `cancelled`, starts as `"draft"` |
| `agreed`        | integer                  | optional                                                                        |
| `scheduled_for` | timestamp with time zone | optional                                                                        |
| `tested_at`     | timestamp with time zone | optional                                                                        |
| `started_at`    | timestamp with time zone | optional                                                                        |
| `finished_at`   | timestamp with time zone | optional                                                                        |
| `by`            | text                     |                                                                                 |
| `created_at`    | timestamp with time zone |                                                                                 |
| `updated_at`    | timestamp with time zone |                                                                                 |

Indexes:

- `status, scheduled_for`
- `created_at ↓`

### broadcast_copies

One person’s copy of a message, so nobody gets it twice.

Rows are deleted 180 days after `created_at`.

| Column         | Type                     |                                                                  |
| -------------- | ------------------------ | ---------------------------------------------------------------- |
| `id`           | text                     | the key                                                          |
| `broadcast_id` | text                     | → `broadcasts`                                                   |
| `account_id`   | text                     | → `accounts`                                                     |
| `promotion`    | boolean                  |                                                                  |
| `status`       | text                     | `sending` `push` `sms` `nowhere` `failed`, starts as `"sending"` |
| `created_at`   | timestamp with time zone |                                                                  |

Indexes:

- `account_id, created_at ↓`

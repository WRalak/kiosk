# What is in the database today

Written by `npm run docs:db` from [`apps/backend/src/models`](../../apps/backend/src/models). Don’t edit it by hand.

Every `number` that is money is a whole number of the currency’s smallest unit, and Mongoose refuses a fraction.
[DATABASE_DESIGN.md](../DATABASE_DESIGN.md) explains the rules; [tables.md](tables.md) is the PostgreSQL design.

## accounts

A person, known by their phone number.

| Field                  | Type     | Rules                                   |
| ---------------------- | -------- | --------------------------------------- |
| `country`              | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `phone`                | string   | required                                |
| `name`                 | string   |                                         |
| `email`                | string   |                                         |
| `language`             | string   | required, one of 11 values              |
| `credit`               | number   | required, at least 0                    |
| `referralCode`         | string   |                                         |
| `activeRole`           | string   | required, `customer` `business` `rider` |
| `deletion`             | object   |                                         |
| `deletion.requestedAt` | date     | required                                |
| `deletion.purgeAfter`  | date     | required                                |
| `deletion.purgedAt`    | date     |                                         |
| `_id`                  | objectid |                                         |
| `createdAt`            | date     |                                         |
| `updatedAt`            | date     |                                         |
| `__v`                  | number   |                                         |

Indexes:

- phone · **unique**
- referralCode · **unique** · only where `{"referralCode":{"$exists":true}}`
- deletion.purgeAfter

## addresses

Where someone wants things brought.

| Field                  | Type     | Rules                                   |
| ---------------------- | -------- | --------------------------------------- |
| `country`              | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `accountId`            | objectid | required, → accounts                    |
| `label`                | string   | required                                |
| `estate`               | string   | required                                |
| `city`                 | string   |                                         |
| `region`               | string   |                                         |
| `street`               | string   |                                         |
| `landmark`             | string   | required                                |
| `building`             | string   |                                         |
| `house`                | string   |                                         |
| `directions`           | string   |                                         |
| `phone`                | string   |                                         |
| `location`             | object   |                                         |
| `location.type`        | string   | required, `Point`                       |
| `location.coordinates` | number[] | required                                |
| `_id`                  | objectid |                                         |
| `createdAt`            | date     |                                         |
| `updatedAt`            | date     |                                         |
| `__v`                  | number   |                                         |

Indexes:

- accountId

## adEvents

Who saw or tapped an advert, as a keyed hash. Off at launch.

| Field | Type     | Rules    |
| ----- | -------- | -------- |
| `key` | string   | required |
| `at`  | date     | required |
| `_id` | objectid |          |
| `__v` | number   |          |

Indexes:

- key · **unique**
- at · **deletes itself** after 7 days

## adminSessions

A signed-in member of staff.

| Field         | Type     | Rules                  |
| ------------- | -------- | ---------------------- |
| `tokenHash`   | string   | required               |
| `adminUserId` | objectid | required, → adminUsers |
| `expiresAt`   | date     | required               |
| `_id`         | objectid |                        |
| `createdAt`   | date     |                        |
| `updatedAt`   | date     |                        |
| `__v`         | number   |                        |

Indexes:

- tokenHash · **unique**
- adminUserId
- expiresAt · **deletes itself** at that time

## adminUsers

KIOSK staff.

| Field            | Type     | Rules                                                                               |
| ---------------- | -------- | ----------------------------------------------------------------------------------- |
| `email`          | string   | required                                                                            |
| `name`           | string   | required                                                                            |
| `role`           | string   | required, `super_admin` `operations` `finance` `support` `verification` `rider_ops` |
| `countries`      | string[] | required                                                                            |
| `passwordHash`   | string   | required                                                                            |
| `totpSecret`     | string   | required                                                                            |
| `lastTotpStep`   | number   | required                                                                            |
| `failedAttempts` | number   | required                                                                            |
| `lockedUntil`    | date     |                                                                                     |
| `active`         | boolean  | required                                                                            |
| `_id`            | objectid |                                                                                     |
| `createdAt`      | date     |                                                                                     |
| `updatedAt`      | date     |                                                                                     |
| `__v`            | number   |                                                                                     |

Indexes:

- email · **unique**

## appStarts

How apps started each day, by version. Counts only.

| Field      | Type     | Rules                         |
| ---------- | -------- | ----------------------------- |
| `day`      | date     | required                      |
| `app`      | string   | `customer` `business` `rider` |
| `platform` | string   | required, `android` `ios`     |
| `version`  | string   | required                      |
| `starts`   | number   | required                      |
| `broke`    | number   | required                      |
| `timed`    | number   | required                      |
| `within3s` | number   | required                      |
| `requests` | number   | required                      |
| `failures` | number   | required                      |
| `_id`      | objectid |                               |

Indexes:

- day · **deletes itself** after 90 days
- day, app, platform, version · **unique**

## auditLogs

Everything staff did, and what was refused. **Can’t be changed or deleted.**

| Field       | Type     | Rules                                   |
| ----------- | -------- | --------------------------------------- |
| `country`   | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `actor`     | string   | required                                |
| `actorRole` | string   |                                         |
| `action`    | string   | required                                |
| `target`    | string   | required                                |
| `ip`        | string   |                                         |
| `outcome`   | string   | required, `ok` `denied` `failed`        |
| `at`        | date     | required                                |
| `_id`       | objectid |                                         |

Indexes:

- at ↓

## businesses

A shop: its own stock, staff, hours, Till and approval. A branch is a business with a `parentId`.

| Field                  | Type                   | Rules                                    |
| ---------------------- | ---------------------- | ---------------------------------------- |
| `country`              | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`  |
| `name`                 | string                 | required                                 |
| `category`             | string                 | required, one of 20 values               |
| `estate`               | string                 | required                                 |
| `landmark`             | string                 | required                                 |
| `location`             | object                 |                                          |
| `location.type`        | string                 | required, `Point`                        |
| `location.coordinates` | number[]               | required                                 |
| `opensAt`              | string                 | required                                 |
| `closesAt`             | string                 | required                                 |
| `open`                 | boolean                | required                                 |
| `minOrder`             | number                 | required, at least 0                     |
| `deliveryModes`        | string[]               | required                                 |
| `till`                 | string                 | required                                 |
| `tillKind`             | string                 | required, `till` `paybill`               |
| `phone`                | string                 |                                          |
| `kraPin`               | string                 | required                                 |
| `status`               | string                 | required, `pending` `active` `suspended` |
| `cover`                | string                 |                                          |
| `rating`               | number                 | at least 0                               |
| `ratingCount`          | number                 | required                                 |
| `review`               | boolean                | required                                 |
| `documents`            | documentarrayelement[] |                                          |
| `documents.type`       | string                 | required                                 |
| `documents.fileKey`    | string                 | required                                 |
| `documents.verified`   | boolean                | required                                 |
| `documents.expiresAt`  | date                   |                                          |
| `parentId`             | objectid               | → businesses                             |
| `payoutHold`           | boolean                | required                                 |
| `_id`                  | objectid               |                                          |
| `createdAt`            | date                   |                                          |
| `updatedAt`            | date                   |                                          |
| `__v`                  | number                 |                                          |

Indexes:

- location (2dsphere)
- status, category, estate
- parentId

## campaigns

A paid placement. Off at launch.

| Field         | Type     | Rules                                                                           |
| ------------- | -------- | ------------------------------------------------------------------------------- |
| `country`     | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                                         |
| `businessId`  | objectid | required, → businesses                                                          |
| `productId`   | objectid | → products                                                                      |
| `placement`   | string   | required, `featured_store` `search` `featured_product` `home_banner` `category` |
| `title`       | string   | required                                                                        |
| `startsAt`    | date     | required                                                                        |
| `endsAt`      | date     | required                                                                        |
| `budget`      | number   | required, at least 1                                                            |
| `status`      | string   | required, `review` `approved` `refused` `stopped`                               |
| `note`        | string   |                                                                                 |
| `impressions` | number   | required                                                                        |
| `clicks`      | number   | required                                                                        |
| `settled`     | boolean  | required                                                                        |
| `_id`         | objectid |                                                                                 |
| `createdAt`   | date     |                                                                                 |
| `updatedAt`   | date     |                                                                                 |
| `__v`         | number   |                                                                                 |

Indexes:

- businessId
- status, placement, startsAt, endsAt

## commissionRules

A commission rate, from a date. **Can’t be changed or deleted.**

| Field           | Type     | Rules                                   |
| --------------- | -------- | --------------------------------------- |
| `country`       | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `category`      | string   | one of 20 values                        |
| `businessId`    | objectid | → businesses                            |
| `pct`           | number   | required, at least 0                    |
| `kind`          | string   | required, `standard` `promotional`      |
| `effectiveFrom` | date     | required                                |
| `effectiveTo`   | date     |                                         |
| `note`          | string   |                                         |
| `by`            | string   | required                                |
| `_id`           | objectid |                                         |
| `createdAt`     | date     |                                         |
| `__v`           | number   |                                         |

Indexes:

- effectiveFrom ↓, _id ↓

## configVersions

Fees, pay, limits and languages, by version. **Can’t be changed or deleted.**

| Field           | Type     | Rules                                   |
| --------------- | -------- | --------------------------------------- |
| `country`       | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `key`           | string   | required, one of 15 values              |
| `value`         | mixed    | required                                |
| `effectiveFrom` | date     | required                                |
| `note`          | string   |                                         |
| `by`            | string   | required                                |
| `_id`           | objectid |                                         |
| `createdAt`     | date     |                                         |
| `__v`           | number   |                                         |

Indexes:

- country, key, effectiveFrom ↓, _id ↓

## counters

Order numbers, finished migrations, scheduled runs and the subsidy budget used.

| Field   | Type   | Rules    |
| ------- | ------ | -------- |
| `_id`   | string | required |
| `value` | number | required |
| `__v`   | number |          |

## counterSales

A sale in the shop, outside KIOSK. None of this money is KIOSK’s.

| Field             | Type                   | Rules                                    |
| ----------------- | ---------------------- | ---------------------------------------- |
| `country`         | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`  |
| `businessId`      | objectid               | required, → businesses                   |
| `by`              | objectid               | required, → accounts                     |
| `clientKey`       | string                 | required                                 |
| `items`           | documentarrayelement[] |                                          |
| `items.productId` | objectid               | → products                               |
| `items.name`      | string                 | required                                 |
| `items.qty`       | number                 | required, at least 1                     |
| `items.total`     | number                 | required, at least 0                     |
| `total`           | number                 | required, at least 0                     |
| `method`          | string                 | required, `cash` `mobile_money` `credit` |
| `reference`       | string                 |                                          |
| `note`            | string                 |                                          |
| `voidedAt`        | date                   |                                          |
| `voidedBy`        | objectid               | → accounts                               |
| `_id`             | objectid               |                                          |
| `createdAt`       | date                   |                                          |
| `updatedAt`       | date                   |                                          |
| `__v`             | number                 |                                          |

Indexes:

- businessId, createdAt ↓
- businessId, clientKey · **unique**
- businessId, reference · **unique** · only where `{"reference":{"$exists":true}}`

## countries

Which countries are open, and who signed each check.

| Field          | Type                   | Rules                                                       |
| -------------- | ---------------------- | ----------------------------------------------------------- |
| `_id`          | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`                     |
| `open`         | boolean                | required                                                    |
| `checks`       | documentarrayelement[] |                                                             |
| `checks.check` | string                 | required, `payments` `legal` `tax` `operations` `languages` |
| `checks.note`  | string                 | required                                                    |
| `checks.by`    | string                 | required                                                    |
| `checks.at`    | date                   | required                                                    |
| `openedAt`     | date                   |                                                             |
| `openedBy`     | string                 |                                                             |
| `createdAt`    | date                   |                                                             |
| `updatedAt`    | date                   |                                                             |

## creditMoves

Every change to KIOSK credit. **Can’t be changed or deleted.**

| Field       | Type     | Rules                                                        |
| ----------- | -------- | ------------------------------------------------------------ |
| `country`   | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                      |
| `key`       | string   | required                                                     |
| `accountId` | objectid | required, → accounts                                         |
| `change`    | number   | required                                                     |
| `kind`      | string   | required, `referral` `loyalty` `order` `returned` `goodwill` |
| `orderId`   | objectid | → orders                                                     |
| `_id`       | objectid |                                                              |
| `createdAt` | date     |                                                              |
| `__v`       | number   |                                                              |

Indexes:

- key · **unique**
- accountId

## faults

An unexpected error, with personal details taken out.

| Field       | Type     | Rules                                                                 |
| ----------- | -------- | --------------------------------------------------------------------- |
| `kind`      | string   | required, `server` `job` `mpesa` `money` `sms` `push` `app` `console` |
| `message`   | string   | required                                                              |
| `detail`    | string   |                                                                       |
| `requestId` | string   |                                                                       |
| `version`   | string   |                                                                       |
| `at`        | date     | required                                                              |
| `_id`       | objectid |                                                                       |

Indexes:

- at · **deletes itself** after 14 days
- kind, at ↓

## favourites

Shops someone has saved.

| Field        | Type     | Rules                                   |
| ------------ | -------- | --------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `accountId`  | objectid | required, → accounts                    |
| `businessId` | objectid | required, → businesses                  |
| `_id`        | objectid |                                         |
| `createdAt`  | date     |                                         |
| `updatedAt`  | date     |                                         |
| `__v`        | number   |                                         |

Indexes:

- accountId, businessId · **unique**

## groupbaskets

A basket several people fill.

| Field                    | Type                   | Rules                                   |
| ------------------------ | ---------------------- | --------------------------------------- |
| `country`                | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `code`                   | string                 | required                                |
| `hostId`                 | objectid               | required, → accounts                    |
| `businessId`             | objectid               | required, → businesses                  |
| `status`                 | string                 | required, `open` `closed`               |
| `people`                 | documentarrayelement[] |                                         |
| `people.accountId`       | objectid               | required, → accounts                    |
| `people.items`           | documentarrayelement[] |                                         |
| `people.items.productId` | objectid               | required, → products                    |
| `people.items.variant`   | string                 |                                         |
| `people.items.addons`    | string[]               |                                         |
| `people.items.note`      | string                 |                                         |
| `people.items.qty`       | number                 | required, at least 1                    |
| `expiresAt`              | date                   | required                                |
| `_id`                    | objectid               |                                         |
| `createdAt`              | date                   |                                         |
| `updatedAt`              | date                   |                                         |
| `__v`                    | number                 |                                         |

Indexes:

- code · **unique**
- expiresAt · **deletes itself** at that time

## incidents

A problem that needs a person. Opens and closes itself.

| Field      | Type     | Rules                          |
| ---------- | -------- | ------------------------------ |
| `key`      | string   | required                       |
| `level`    | string   | required, `critical` `warning` |
| `title`    | string   | required                       |
| `detail`   | string   | required                       |
| `section`  | string   | required, one of 20 values     |
| `open`     | boolean  | required                       |
| `openedAt` | date     | required                       |
| `closedAt` | date     |                                |
| `toldAt`   | date     |                                |
| `_id`      | objectid |                                |

Indexes:

- closedAt · **deletes itself** after 90 days
- key · **unique** · only where `{"open":true}`
- openedAt ↓

## jobs

One trip: a pickup and up to three deliveries.

| Field                        | Type                   | Rules                                                              |
| ---------------------------- | ---------------------- | ------------------------------------------------------------------ |
| `country`                    | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`                            |
| `businessId`                 | objectid               | required, → businesses                                             |
| `pickup`                     | object                 | required                                                           |
| `pickup.type`                | string                 | required, `Point`                                                  |
| `pickup.coordinates`         | number[]               | required                                                           |
| `estate`                     | string                 | required                                                           |
| `drops`                      | documentarrayelement[] |                                                                    |
| `drops.orderId`              | objectid               | required, → orders                                                 |
| `drops.estate`               | string                 | required                                                           |
| `drops.location`             | object                 | required                                                           |
| `drops.location.type`        | string                 | required, `Point`                                                  |
| `drops.location.coordinates` | number[]               | required                                                           |
| `drops.collectCash`          | number                 | required, at least 0                                               |
| `drops.items`                | number                 | required, at least 0                                               |
| `drops.status`               | string                 | required, `waiting` `delivered` `failed` `cancelled`               |
| `drops.proof`                | string                 | `pin` `photo`                                                      |
| `drops.failReason`           | string                 | `no_answer` `bad_address` `refused` `no_cash` `unsafe`             |
| `drops.failNote`             | string                 |                                                                    |
| `drops.doneAt`               | date                   |                                                                    |
| `distanceKm`                 | number                 | required, at least 0                                               |
| `earnings`                   | number                 | required, at least 0                                               |
| `earningLines`               | documentarrayelement[] |                                                                    |
| `earningLines.label`         | string                 |                                                                    |
| `earningLines.amount`        | number                 | required, at least 0                                               |
| `status`                     | string                 | required, `offered` `accepted` `picked_up` `completed` `cancelled` |
| `riderId`                    | objectid               | → riders                                                           |
| `declinedBy`                 | objectid[]             | → riders                                                           |
| `acceptedAt`                 | date                   |                                                                    |
| `arrivedAt`                  | date                   |                                                                    |
| `pickedUpAt`                 | date                   |                                                                    |
| `finishedAt`                 | date                   |                                                                    |
| `review`                     | boolean                | required                                                           |
| `_id`                        | objectid               |                                                                    |
| `createdAt`                  | date                   |                                                                    |
| `updatedAt`                  | date                   |                                                                    |
| `__v`                        | number                 |                                                                    |

Indexes:

- businessId
- riderId · **unique** · only where `{"status":{"$in":["accepted","picked_up"]},"riderId":{"$exists":true}}`
- status, createdAt
- riderId, createdAt ↓
- drops.orderId

## ledgerEntries

The books: each row moves one amount from a credit account to a debit account. **Can’t be changed or deleted.**

| Field        | Type     | Rules                                         |
| ------------ | -------- | --------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`       |
| `key`        | string   | required                                      |
| `type`       | string   | required, one of 20 values                    |
| `debit`      | string   | required, one of 29 values                    |
| `credit`     | string   | required, one of 29 values                    |
| `amount`     | number   | required, at least 1                          |
| `currency`   | string   | required, `KES` `UGX` `TZS` `RWF` `GHS` `NGN` |
| `status`     | string   | required, `posted`                            |
| `at`         | date     | required                                      |
| `actor`      | string   | required                                      |
| `reference`  | string   | required                                      |
| `orderId`    | objectid | → orders                                      |
| `businessId` | objectid | → businesses                                  |
| `riderId`    | objectid | → riders                                      |
| `accountId`  | objectid | → accounts                                    |
| `reverses`   | objectid | → ledgerEntries                               |
| `simulated`  | boolean  | required                                      |
| `meta`       | mixed    |                                               |
| `_id`        | objectid |                                               |

Indexes:

- key · **unique**
- at ↓
- businessId, at ↓
- riderId, at ↓
- orderId
- reverses · **unique** · only where `{"reverses":{"$exists":true}}`

## locationPings

The way a rider went on one trip.

| Field                  | Type     | Rules              |
| ---------------------- | -------- | ------------------ |
| `riderId`              | objectid | required, → riders |
| `jobId`                | objectid | required, → jobs   |
| `location`             | object   | required           |
| `location.type`        | string   | required, `Point`  |
| `location.coordinates` | number[] | required           |
| `simulated`            | boolean  | required           |
| `at`                   | date     | required           |
| `_id`                  | objectid |                    |

Indexes:

- at · **deletes itself** after 30 days
- jobId, at

## orders

An order. Amounts and rates are fixed when it is placed.

| Field                          | Type                   | Rules                                                                                                                           |
| ------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `country`                      | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`                                                                                         |
| `number`                       | string                 | required                                                                                                                        |
| `customerId`                   | objectid               | required, → accounts                                                                                                            |
| `businessId`                   | objectid               | required, → businesses                                                                                                          |
| `items`                        | documentarrayelement[] |                                                                                                                                 |
| `items.productId`              | objectid               | required, → products                                                                                                            |
| `items.name`                   | string                 | required                                                                                                                        |
| `items.variant`                | string                 |                                                                                                                                 |
| `items.addons`                 | documentarrayelement[] |                                                                                                                                 |
| `items.addons.label`           | string                 | required                                                                                                                        |
| `items.addons.price`           | number                 | required, at least 0                                                                                                            |
| `items.note`                   | string                 |                                                                                                                                 |
| `items.qty`                    | number                 | required, at least 1                                                                                                            |
| `items.unitPrice`              | number                 | required, at least 0                                                                                                            |
| `subtotal`                     | number                 | required, at least 0                                                                                                            |
| `deliveryFee`                  | number                 | required, at least 0                                                                                                            |
| `surge`                        | number                 | required, at least 0                                                                                                            |
| `distanceKm`                   | number                 | at least 0                                                                                                                      |
| `economics`                    | object                 |                                                                                                                                 |
| `economics.fee`                | number                 | required, at least 0                                                                                                            |
| `economics.riderPay`           | number                 | required, at least 0                                                                                                            |
| `economics.processing`         | number                 | required, at least 0                                                                                                            |
| `economics.operating`          | number                 | required, at least 0                                                                                                            |
| `economics.margin`             | number                 | required                                                                                                                        |
| `economics.shortfall`          | number                 | required, at least 0                                                                                                            |
| `economics.minimumMargin`      | number                 | required, at least 0                                                                                                            |
| `subsidy`                      | object                 |                                                                                                                                 |
| `subsidy.reserved`             | number                 | required, at least 0                                                                                                            |
| `subsidy.used`                 | number                 | at least 0                                                                                                                      |
| `subsidy.budget`               | string                 | required                                                                                                                        |
| `serviceFee`                   | number                 | required, at least 0                                                                                                            |
| `credit`                       | number                 | required, at least 0                                                                                                            |
| `discount`                     | number                 | required, at least 0                                                                                                            |
| `promotions`                   | documentarrayelement[] |                                                                                                                                 |
| `promotions.promotionId`       | objectid               | required, → promotions                                                                                                          |
| `promotions.amount`            | number                 | required, at least 0                                                                                                            |
| `promotions.funder`            | string                 | required, `business` `kiosk`                                                                                                    |
| `code`                         | string                 |                                                                                                                                 |
| `commissionPct`                | number                 | required                                                                                                                        |
| `commission`                   | number                 | required, at least 0                                                                                                            |
| `commissionRuleId`             | objectid               | → commissionRules                                                                                                               |
| `review`                       | boolean                | required                                                                                                                        |
| `flags`                        | string[]               |                                                                                                                                 |
| `total`                        | number                 | required, at least 0                                                                                                            |
| `slot`                         | string                 | required, `now` `scheduled`                                                                                                     |
| `scheduledFor`                 | date                   |                                                                                                                                 |
| `address`                      | object                 |                                                                                                                                 |
| `address.label`                | string                 |                                                                                                                                 |
| `address.estate`               | string                 |                                                                                                                                 |
| `address.city`                 | string                 |                                                                                                                                 |
| `address.region`               | string                 |                                                                                                                                 |
| `address.street`               | string                 |                                                                                                                                 |
| `address.landmark`             | string                 |                                                                                                                                 |
| `address.building`             | string                 |                                                                                                                                 |
| `address.house`                | string                 |                                                                                                                                 |
| `address.directions`           | string                 |                                                                                                                                 |
| `address.phone`                | string                 |                                                                                                                                 |
| `address.location`             | object                 |                                                                                                                                 |
| `address.location.type`        | string                 | required, `Point`                                                                                                               |
| `address.location.coordinates` | number[]               | required                                                                                                                        |
| `instructions`                 | string                 |                                                                                                                                 |
| `paymentMethod`                | string                 | required, `mpesa` `cash` `airtel` `mtn` `telecel` `tigo` `card` `bank` `ussd`                                                   |
| `paymentStatus`                | string                 | required, `unpaid` `processing` `paid` `failed` `refunded`                                                                      |
| `paymentStartedAt`             | date                   |                                                                                                                                 |
| `status`                       | string                 | required, `pending` `accepted` `preparing` `ready` `rider_assigned` `picked_up` `on_the_way` `delivered` `cancelled` `rejected` |
| `history`                      | documentarrayelement[] |                                                                                                                                 |
| `history.status`               | string                 | required, `pending` `accepted` `preparing` `ready` `rider_assigned` `picked_up` `on_the_way` `delivered` `cancelled` `rejected` |
| `history.at`                   | date                   | required                                                                                                                        |
| `deliveryMode`                 | string                 | `kiosk_rider` `own_staff` `pickup`                                                                                              |
| `riderId`                      | objectid               | → riders                                                                                                                        |
| `deliveryPinHash`              | string                 |                                                                                                                                 |
| `proofPhotoKey`                | string                 |                                                                                                                                 |
| `failReason`                   | string                 |                                                                                                                                 |
| `closeReason`                  | string                 |                                                                                                                                 |
| `rating`                       | number                 | at least 1                                                                                                                      |
| `ratedAt`                      | date                   |                                                                                                                                 |
| `deliveredAt`                  | date                   |                                                                                                                                 |
| `clientKey`                    | string                 |                                                                                                                                 |
| `refundRequests`               | number                 | required                                                                                                                        |
| `told`                         | string[]               |                                                                                                                                 |
| `_id`                          | objectid               |                                                                                                                                 |
| `createdAt`                    | date                   |                                                                                                                                 |
| `updatedAt`                    | date                   |                                                                                                                                 |
| `__v`                          | number                 |                                                                                                                                 |

Indexes:

- number · **unique**
- businessId, createdAt ↓
- customerId, createdAt ↓
- customerId, clientKey · **unique** · only where `{"clientKey":{"$exists":true}}`
- status, paymentStatus, createdAt
- status, updatedAt
- riderId, createdAt ↓
- deliveredAt ↓

## otpCodes

The sign-in code waiting for a number.

| Field        | Type     | Rules    |
| ------------ | -------- | -------- |
| `phone`      | string   | required |
| `codeHash`   | string   | required |
| `attempts`   | number   | required |
| `expiresAt`  | date     | required |
| `lastSentAt` | date     | required |
| `_id`        | objectid |          |
| `createdAt`  | date     |          |
| `updatedAt`  | date     |          |
| `__v`        | number   |          |

Indexes:

- phone · **unique**
- expiresAt · **deletes itself** at that time

## payments

Money asked for. Confirmed only after KIOSK asks the provider itself.

| Field               | Type     | Rules                                                                         |
| ------------------- | -------- | ----------------------------------------------------------------------------- |
| `country`           | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                                       |
| `orderId`           | objectid | → orders                                                                      |
| `riderId`           | objectid | → riders                                                                      |
| `provider`          | string   | required, `mpesa` `airtel` `mtn` `paystack`                                   |
| `method`            | string   | required, `mpesa` `cash` `airtel` `mtn` `telecel` `tigo` `card` `bank` `ussd` |
| `currency`          | string   | required, `KES` `UGX` `TZS` `RWF` `GHS` `NGN`                                 |
| `phone`             | string   |                                                                               |
| `amount`            | number   | required, at least 0                                                          |
| `checkoutRequestId` | string   | required                                                                      |
| `checkoutUrl`       | string   |                                                                               |
| `merchantRequestId` | string   |                                                                               |
| `mpesaReceipt`      | string   |                                                                               |
| `status`            | string   | required, `pending` `confirmed` `failed` `expired`                            |
| `resultCode`        | string   |                                                                               |
| `rawCallback`       | mixed    |                                                                               |
| `verifiedAt`        | date     |                                                                               |
| `lastCheckedAt`     | date     |                                                                               |
| `returned`          | boolean  |                                                                               |
| `simulated`         | boolean  | required                                                                      |
| `simulatedOutcome`  | string   | `paid` `wrong_pin`                                                            |
| `_id`               | objectid |                                                                               |
| `createdAt`         | date     |                                                                               |
| `updatedAt`         | date     |                                                                               |
| `__v`               | number   |                                                                               |

Indexes:

- checkoutRequestId · **unique**
- mpesaReceipt · **unique** · only where `{"mpesaReceipt":{"$exists":true}}`
- orderId · **unique** · only where `{"status":"pending","orderId":{"$exists":true}}`
- orderId, createdAt ↓
- status, createdAt

## payouts

Money on its way to a business, a rider or a customer.

| Field            | Type     | Rules                                                               |
| ---------------- | -------- | ------------------------------------------------------------------- |
| `country`        | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                             |
| `payeeType`      | string   | required, `business` `rider` `customer`                             |
| `payeeId`        | objectid | required                                                            |
| `refundId`       | objectid | → refunds                                                           |
| `paymentId`      | objectid | → payments                                                          |
| `periodFrom`     | date     |                                                                     |
| `periodTo`       | date     | required                                                            |
| `gross`          | number   | required, at least 0                                                |
| `deductions`     | number   | required, at least 0                                                |
| `net`            | number   | required, at least 1                                                |
| `channel`        | string   | required, `b2c` `till` `paybill`                                    |
| `provider`       | string   | required, `mpesa` `airtel` `mtn` `paystack` `bank`                  |
| `currency`       | string   | required, `KES` `UGX` `TZS` `RWF` `GHS` `NGN`                       |
| `destination`    | string   | required                                                            |
| `status`         | string   | required, `waiting` `sending` `unknown` `failed` `paid` `cancelled` |
| `preparedBy`     | string   | required                                                            |
| `approvedBy`     | string   |                                                                     |
| `requestId`      | string   |                                                                     |
| `conversationId` | string   |                                                                     |
| `mpesaRef`       | string   |                                                                     |
| `failure`        | string   |                                                                     |
| `attempts`       | number   | required                                                            |
| `sentAt`         | date     |                                                                     |
| `paidAt`         | date     |                                                                     |
| `simulated`      | boolean  | required                                                            |
| `_id`            | objectid |                                                                     |
| `createdAt`      | date     |                                                                     |
| `updatedAt`      | date     |                                                                     |
| `__v`            | number   |                                                                     |

Indexes:

- payeeId · **unique** · only where `{"status":{"$in":["waiting","sending","unknown","failed"]},"payeeType":{"$in":["business","rider"]}}`
- refundId · **unique** · only where `{"refundId":{"$exists":true}}`
- paymentId · **unique** · only where `{"paymentId":{"$exists":true}}`
- mpesaRef · **unique** · only where `{"mpesaRef":{"$exists":true}}`
- requestId
- status, createdAt ↓
- payeeType, payeeId, createdAt ↓

## pointLots

Points from one order, used oldest first.

| Field       | Type     | Rules                                   |
| ----------- | -------- | --------------------------------------- |
| `country`   | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `accountId` | objectid | required, → accounts                    |
| `orderId`   | objectid | required, → orders                      |
| `earned`    | number   | required, at least 1                    |
| `remaining` | number   | required, at least 0                    |
| `expiresAt` | date     | required                                |
| `_id`       | objectid |                                         |
| `createdAt` | date     |                                         |
| `updatedAt` | date     |                                         |
| `__v`       | number   |                                         |

Indexes:

- orderId · **unique**
- accountId, expiresAt

## pointMoves

Every change to points. **Can’t be changed or deleted.**

| Field       | Type     | Rules                                              |
| ----------- | -------- | -------------------------------------------------- |
| `country`   | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`            |
| `accountId` | objectid | required, → accounts                               |
| `change`    | number   | required                                           |
| `kind`      | string   | required, `earned` `redeemed` `expired` `refunded` |
| `orderId`   | objectid | → orders                                           |
| `_id`       | objectid |                                                    |
| `createdAt` | date     |                                                    |
| `__v`       | number   |                                                    |

Indexes:

- accountId

## productReports

A customer says a listing is wrong.

| Field       | Type     | Rules                                   |
| ----------- | -------- | --------------------------------------- |
| `country`   | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `productId` | objectid | required, → products                    |
| `accountId` | objectid | required, → accounts                    |
| `reason`    | string   | required                                |
| `_id`       | objectid |                                         |
| `createdAt` | date     |                                         |
| `updatedAt` | date     |                                         |
| `__v`       | number   |                                         |

Indexes:

- productId, accountId · **unique**

## products

Something a business sells, with how many there are.

| Field                 | Type                   | Rules                                   |
| --------------------- | ---------------------- | --------------------------------------- |
| `country`             | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `businessId`          | objectid               | required, → businesses                  |
| `name`                | string                 | required                                |
| `description`         | string                 |                                         |
| `section`             | string                 | required                                |
| `price`               | number                 | required, at least 0                    |
| `wasPrice`            | number                 | at least 0                              |
| `variants`            | documentarrayelement[] |                                         |
| `variants.label`      | string                 | required                                |
| `variants.price`      | number                 | required, at least 0                    |
| `addons`              | documentarrayelement[] |                                         |
| `addons.label`        | string                 | required                                |
| `addons.price`        | number                 | required, at least 0                    |
| `stock`               | number                 | required, at least 0                    |
| `lowStockAt`          | number                 | required, at least 0                    |
| `available`           | boolean                | required                                |
| `blocked`             | boolean                | required                                |
| `reports`             | number                 | required                                |
| `images`              | string[]               |                                         |
| `flags.prescription`  | boolean                |                                         |
| `flags.ageRestricted` | boolean                |                                         |
| `_id`                 | objectid               |                                         |
| `createdAt`           | date                   |                                         |
| `updatedAt`           | date                   |                                         |
| `__v`                 | number                 |                                         |

Indexes:

- businessId, section, name

## promotions

An offer, with or without a code. Without a business it is KIOSK’s.

| Field            | Type       | Rules                                                     |
| ---------------- | ---------- | --------------------------------------------------------- |
| `country`        | string     | required, `KE` `UG` `TZ` `RW` `GH` `NG`                   |
| `businessId`     | objectid   | → businesses                                              |
| `name`           | string     | required                                                  |
| `code`           | string     |                                                           |
| `type`           | string     | required, `percent` `fixed` `bogo` `deal` `free_delivery` |
| `value`          | number     | required, at least 0                                      |
| `productIds`     | objectid[] | → products                                                |
| `minSpend`       | number     | required, at least 0                                      |
| `estates`        | string[]   |                                                           |
| `firstOrderOnly` | boolean    | required                                                  |
| `startsAt`       | date       | required                                                  |
| `endsAt`         | date       | required                                                  |
| `active`         | boolean    | required                                                  |
| `budget`         | number     | at least 0                                                |
| `maxDiscount`    | number     | at least 0                                                |
| `maxUses`        | number     | at least 1                                                |
| `perCustomer`    | number     | at least 1                                                |
| `spent`          | number     | required, at least 0                                      |
| `redemptions`    | number     | required, at least 0                                      |
| `_id`            | objectid   |                                                           |
| `createdAt`      | date       |                                                           |
| `updatedAt`      | date       |                                                           |
| `__v`            | number     |                                                           |

Indexes:

- country, code · **unique** · only where `{"code":{"$exists":true},"active":true}`
- businessId, active

## promotionUses

Who used a code, as a keyed hash that outlives the account.

| Field         | Type     | Rules                                   |
| ------------- | -------- | --------------------------------------- |
| `country`     | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `promotionId` | objectid | required, → promotions                  |
| `phoneHash`   | string   | required                                |
| `orderId`     | objectid | required, → orders                      |
| `_id`         | objectid |                                         |
| `createdAt`   | date     |                                         |
| `updatedAt`   | date     |                                         |
| `__v`         | number   |                                         |

Indexes:

- promotionId, phoneHash · **unique**

## rateLimits

How often something was tried in a period.

| Field       | Type     | Rules    |
| ----------- | -------- | -------- |
| `key`       | string   | required |
| `count`     | number   | required |
| `expiresAt` | date     | required |
| `_id`       | objectid |          |
| `__v`       | number   |          |

Indexes:

- key · **unique**
- expiresAt · **deletes itself** at that time

## referrals

Who invited whom.

| Field        | Type     | Rules                                           |
| ------------ | -------- | ----------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`         |
| `referrerId` | objectid | required, → accounts                            |
| `friendId`   | objectid | required, → accounts                            |
| `phoneHash`  | string   | required                                        |
| `status`     | string   | required, `waiting` `rewarded` `held` `refused` |
| `reason`     | string   |                                                 |
| `orderId`    | objectid | → orders                                        |
| `rewardedAt` | date     |                                                 |
| `_id`        | objectid |                                                 |
| `createdAt`  | date     |                                                 |
| `updatedAt`  | date     |                                                 |
| `__v`        | number   |                                                 |

Indexes:

- referrerId
- friendId · **unique**
- phoneHash · **unique**

## refunds

Money to give back, who bears it and who decided.

| Field            | Type     | Rules                                              |
| ---------------- | -------- | -------------------------------------------------- |
| `country`        | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`            |
| `orderId`        | objectid | required, → orders                                 |
| `amount`         | number   | required, at least 0                               |
| `reason`         | string   | required                                           |
| `status`         | string   | required, `requested` `approved` `declined` `paid` |
| `kind`           | string   | required, `complaint` `cancelled` `overpayment`    |
| `borneBy`        | string   | `business` `kiosk`                                 |
| `businessView`   | string   | `agrees` `disagrees`                               |
| `businessPart`   | number   | required, at least 0                               |
| `commissionBack` | number   | required, at least 0                               |
| `decidedBy`      | objectid | → adminUsers                                       |
| `note`           | string   |                                                    |
| `_id`            | objectid |                                                    |
| `createdAt`      | date     |                                                    |
| `updatedAt`      | date     |                                                    |
| `__v`            | number   |                                                    |

Indexes:

- orderId

## riders

A rider: vehicle, status, last place and the cash they hold.

| Field                      | Type                   | Rules                                                |
| -------------------------- | ---------------------- | ---------------------------------------------------- |
| `country`                  | string                 | required, `KE` `UG` `TZ` `RW` `GH` `NG`              |
| `accountId`                | objectid               | required, → accounts                                 |
| `vehicle`                  | string                 | required, `motorbike` `bicycle` `tuktuk` `car` `van` |
| `plate`                    | string                 |                                                      |
| `estate`                   | string                 | required                                             |
| `status`                   | string                 | required, `offline` `online` `on_delivery`           |
| `lastLocation`             | object                 |                                                      |
| `lastLocation.type`        | string                 | required, `Point`                                    |
| `lastLocation.coordinates` | number[]               | required                                             |
| `lastSeenAt`               | date                   |                                                      |
| `rating`                   | number                 | at least 0                                           |
| `onTimePct`                | number                 | at least 0                                           |
| `cashInHand`               | number                 | required, at least 0                                 |
| `suspended`                | boolean                | required                                             |
| `drops`                    | number                 | required                                             |
| `lateDrops`                | number                 | required                                             |
| `documents`                | documentarrayelement[] |                                                      |
| `documents.type`           | string                 | required                                             |
| `documents.fileKey`        | string                 | required                                             |
| `documents.verified`       | boolean                | required                                             |
| `documents.expiresAt`      | date                   |                                                      |
| `emergency`                | object                 |                                                      |
| `emergency.name`           | string                 |                                                      |
| `emergency.phone`          | string                 |                                                      |
| `payoutHold`               | boolean                | required                                             |
| `_id`                      | objectid               |                                                      |
| `createdAt`                | date                   |                                                      |
| `updatedAt`                | date                   |                                                      |
| `__v`                      | number                 |                                                      |

Indexes:

- accountId · **unique**
- lastLocation (2dsphere)

## roleGrants

Which apps a person may use, and who approved it.

| Field        | Type     | Rules                                                           |
| ------------ | -------- | --------------------------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                         |
| `accountId`  | objectid | required, → accounts                                            |
| `role`       | string   | required, `customer` `business` `rider`                         |
| `status`     | string   | required, `pending` `approved` `rejected`                       |
| `businessId` | objectid | → businesses                                                    |
| `staffRole`  | string   | `owner` `manager` `cashier` `order_manager` `inventory_manager` |
| `riderId`    | objectid | → riders                                                        |
| `note`       | string   |                                                                 |
| `decidedBy`  | objectid | → adminUsers                                                    |
| `decidedAt`  | date     |                                                                 |
| `_id`        | objectid |                                                                 |
| `createdAt`  | date     |                                                                 |
| `updatedAt`  | date     |                                                                 |
| `__v`        | number   |                                                                 |

Indexes:

- accountId, role · **unique**
- role, status, updatedAt

## sessions

One signed-in app on one phone. Only hashes of its keys.

| Field             | Type     | Rules                                   |
| ----------------- | -------- | --------------------------------------- |
| `tokenHash`       | string   | required                                |
| `accessExpiresAt` | date     | required                                |
| `refreshHash`     | string   | required                                |
| `parentHash`      | string   |                                         |
| `used`            | boolean  | required                                |
| `spent`           | string[] |                                         |
| `accountId`       | objectid | required, → accounts                    |
| `activeRole`      | string   | required, `customer` `business` `rider` |
| `app`             | string   | `customer` `business` `rider`           |
| `expiresAt`       | date     | required                                |
| `device`          | string   |                                         |
| `pushToken`       | string   |                                         |
| `_id`             | objectid |                                         |
| `createdAt`       | date     |                                         |
| `updatedAt`       | date     |                                         |
| `__v`             | number   |                                         |

Indexes:

- tokenHash · **unique**
- accountId
- expiresAt · **deletes itself** at that time
- refreshHash · **unique**
- parentHash
- spent

## signInEvents

What happened when people signed in, as keyed hashes, to spot abuse.

| Field        | Type     | Rules                                              |
| ------------ | -------- | -------------------------------------------------- |
| `kind`       | string   | required, `sent` `verified` `wrong_code` `refused` |
| `phoneHash`  | string   | required                                           |
| `deviceHash` | string   |                                                    |
| `ipHash`     | string   | required                                           |
| `reason`     | string   |                                                    |
| `at`         | date     | required                                           |
| `expiresAt`  | date     | required                                           |
| `_id`        | objectid |                                                    |

Indexes:

- expiresAt · **deletes itself** at that time
- phoneHash, at ↓
- deviceHash, at ↓
- ipHash, at ↓
- kind, at ↓

## staff

Who works in a business, and as what.

| Field        | Type     | Rules                                                                     |
| ------------ | -------- | ------------------------------------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                                   |
| `businessId` | objectid | required, → businesses                                                    |
| `accountId`  | objectid | required, → accounts                                                      |
| `staffRole`  | string   | required, `owner` `manager` `cashier` `order_manager` `inventory_manager` |
| `active`     | boolean  | required                                                                  |
| `_id`        | objectid |                                                                           |
| `createdAt`  | date     |                                                                           |
| `updatedAt`  | date     |                                                                           |
| `__v`        | number   |                                                                           |

Indexes:

- businessId, accountId · **unique**

## stockMoves

Every change to stock, and why. **Can’t be changed or deleted.**

| Field        | Type     | Rules                                                                 |
| ------------ | -------- | --------------------------------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`                               |
| `productId`  | objectid | required, → products                                                  |
| `businessId` | objectid | required, → businesses                                                |
| `change`     | number   | required                                                              |
| `reason`     | string   | required, `restock` `adjustment` `damaged` `return` `order` `counter` |
| `balance`    | number   | required, at least 0                                                  |
| `by`         | objectid | required, → accounts                                                  |
| `_id`        | objectid |                                                                       |
| `createdAt`  | date     |                                                                       |
| `updatedAt`  | date     |                                                                       |
| `__v`        | number   |                                                                       |

Indexes:

- businessId, createdAt ↓

## subscriptions

The plan a business is on. Off at launch.

| Field        | Type     | Rules                                        |
| ------------ | -------- | -------------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG`      |
| `businessId` | objectid | required, → businesses                       |
| `plan`       | string   | required, `free` `growth` `pro` `enterprise` |
| `price`      | number   | required, at least 0                         |
| `renewsAt`   | date     |                                              |
| `status`     | string   | required, `active` `cancelling`              |
| `_id`        | objectid |                                              |
| `createdAt`  | date     |                                              |
| `updatedAt`  | date     |                                              |
| `__v`        | number   |                                              |

Indexes:

- businessId · **unique**

## tickets

A question, a dispute or an SOS.

| Field        | Type     | Rules                                   |
| ------------ | -------- | --------------------------------------- |
| `country`    | string   | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `accountId`  | objectid | required, → accounts                    |
| `orderId`    | objectid | → orders                                |
| `message`    | string   | required                                |
| `kind`       | string   | required, `support` `dispute` `safety`  |
| `role`       | string   | required, `customer` `business` `rider` |
| `status`     | string   | required, `open` `resolved`             |
| `outcome`    | string   |                                         |
| `owner`      | string   |                                         |
| `reply`      | string   |                                         |
| `resolvedBy` | string   |                                         |
| `_id`        | objectid |                                         |
| `createdAt`  | date     |                                         |
| `updatedAt`  | date     |                                         |
| `__v`        | number   |                                         |

Indexes:

- accountId

## uploads

A file someone was allowed to send.

| Field         | Type     | Rules                                  |
| ------------- | -------- | -------------------------------------- |
| `key`         | string   | required                               |
| `accountId`   | objectid | required, → accounts                   |
| `purpose`     | string   | required, `document` `product` `proof` |
| `contentType` | string   | required                               |
| `size`        | number   | required                               |
| `attached`    | boolean  | required                               |
| `_id`         | objectid |                                        |
| `createdAt`   | date     |                                        |
| `updatedAt`   | date     |                                        |
| `__v`         | number   |                                        |

Indexes:

- key · **unique**
- accountId

## zones

A neighbourhood KIOSK delivers to, with its edges on the map.

| Field                 | Type         | Rules                                   |
| --------------------- | ------------ | --------------------------------------- |
| `country`             | string       | required, `KE` `UG` `TZ` `RW` `GH` `NG` |
| `estate`              | string       | required                                |
| `city`                | string       | required                                |
| `region`              | string       | required                                |
| `centre`              | number[]     |                                         |
| `polygon`             | object       | required                                |
| `polygon.type`        | string       | required, `Polygon`                     |
| `polygon.coordinates` | number[][][] | required                                |
| `deliveryFee`         | number       | required, at least 0                    |
| `active`              | boolean      | required                                |
| `_id`                 | objectid     |                                         |
| `createdAt`           | date         |                                         |
| `updatedAt`           | date         |                                         |
| `__v`                 | number       |                                         |

Indexes:

- country, estate · **unique**
- polygon (2dsphere)

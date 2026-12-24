# Database design

|                            | Today                                                     | Designed                                                                                             |
| -------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Database                   | MongoDB 8, a replica set                                  | PostgreSQL 16 with PostGIS                                                                           |
| Where it is written        | [`apps/backend/src/models`](../apps/backend/src/models)   | [`target-schema.sql`](database/target-schema.sql)                                                    |
| Every field, key and index | [collections.md](database/collections.md): 45 collections | [tables.md](database/tables.md): 92 tables                                                           |
| Diagrams                   | [database-today.md](diagrams/database-today.md)           | [database.md](diagrams/database.md)                                                                  |
| State                      | Runs, tested                                              | A real server accepts it, and [35 checks](database/target-schema.test.sql) hold. **Nothing uses it** |

[ADR 1](ARCHITECTURE_DECISION_RECORDS/0001-keep-mongodb.md) says why KIOSK stays on MongoDB for launch, and what would change that.

## Rules both follow

- **Keys.** MongoDB's own ids today, UUIDs in the design. People see order numbers such as `K2051`, never keys.
- **Money** is a whole number of the smallest unit that counts: shillings, or pesewas in Ghana. Mongoose refuses a fraction. The design uses
  `bigint` and has no floating-point column at all.
- **Rates** are percentages with at most two decimals. The result is rounded once, to a whole unit.
- **Snapshots.** An order keeps the names, prices, rates and address it was placed with. Later changes never reach it.
- **One country.** Every record has one, added in one place. In the design, keys that pair an id with its country or currency make a mix impossible.
- **Changes that belong together** are one transaction: an order with its stock and budget; a delivery with its ledger rows.
- **Two people at once.** An update names the state it expects. The second person changes nothing and gets 409.

## What keeps shops apart

Each shop route takes the business from the staff record, and puts it in every query. `security.test.ts` tries every route with another shop's
ids. The design adds a second lock inside PostgreSQL: with no shop set, a shop's connection sees no rows, and with one set, only its own.
It can move an order along but not write its amounts or commission.

## History that can't change

`ledgerEntries`, `auditLogs`, `configVersions`, `commissionRules`, `stockMoves`, `creditMoves` and `pointMoves` only grow. There are two locks:

1. The model refuses any update or deletion (`appendOnly` in [`models/types.ts`](../apps/backend/src/models/types.ts)).
2. A database user without that right. Make it once, as an administrator, and use it in `MONGODB_URI`:

```bash
npm run db:role -- kiosk
```

It prints the commands to paste into `mongosh`. Tried on a server with passwords on: editing, deleting and dropping history were all refused,
and setup, migration and posting to the ledger still worked. How to use it in production, also with Atlas: [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md#database-mongodb).

## Deleting, and how long things are kept

| What                                                                  | How it goes                                              | Kept                                                  |
| --------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Name, email, phone, push address                                      | At once when someone deletes their account               | –                                                     |
| Addresses, documents and their files, order notes and delivery places | By the hourly purge                                      | 30 days after deletion                                |
| Orders, payments, refunds, payouts, ledger                            | Never by the app                                         | 7 years is planned. **An accountant must confirm it** |
| Audit log                                                             | Never by the app                                         | As above                                              |
| Rider's route                                                         | By itself                                                | 30 days                                               |
| Sign-in history                                                       | By itself                                                | 7 days, 90 for a success                              |
| Codes, sessions, limits, staff sessions, group baskets                | By themselves                                            | Until they end                                        |
| Errors                                                                | By themselves                                            | 14 days                                               |
| Closed incidents and app start counts                                 | By themselves                                            | 90 days                                               |
| Products, shops, riders, staff                                        | Switched off or marked, because old orders point to them | With the orders                                       |

Nothing yet deletes financial records after the legal period. It isn't needed for years, and should not be automatic.

## From the brief's list to both designs

| Asked for                                                      | Today                                                                           | Design                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| countries                                                      | `countries`, and fixed facts in `countries.ts`                                  | `countries`, `country_checks`                                                |
| regions, cities, neighbourhoods, delivery_zones                | `zones` holds the name, city and county, middle and edges together              | four tables                                                                  |
| users, user_sessions                                           | `accounts`, `sessions`                                                          | `users`, `user_sessions`, `spent_refresh_keys`                               |
| roles, permissions, user_roles                                 | `roleGrants`, `staff`, `adminUsers`; what each role may do is in `constants.ts` | `roles`, `permissions`, `role_permissions`, `user_roles`, `admin_user_roles` |
| customers, customer_preferences                                | in `accounts`; preferences are on the phone                                     | two tables                                                                   |
| customer_addresses, customer_favourites                        | `addresses`, `favourites`                                                       | the same names                                                               |
| businesses, business_branches                                  | `businesses` with `parentId`                                                    | the company, and each place it sells                                         |
| business_documents, business_verifications                     | in `businesses`, `roleGrants`                                                   | two tables                                                                   |
| business_staff, business_payout_accounts                       | `staff`; Till in `businesses`                                                   | `business_staff`; a row for each Till it ever had                            |
| categories                                                     | `constants.ts`; order and visibility in `configVersions`                        | `categories`, `country_categories`                                           |
| products, product_variants, product_images, product_attributes | all in `products`; **no attributes**                                            | four tables                                                                  |
| inventory, inventory_movements                                 | `products.stock`, `stockMoves`                                                  | two tables                                                                   |
| carts, cart_items, saved_carts                                 | on the phone; `groupbaskets`; **no saved baskets**                              | three tables                                                                 |
| orders, order_items, order_status_history, order_cancellations | all in `orders`                                                                 | four tables, and the allowed steps as data                                   |
| order_notes                                                    | **no staff notes**                                                              | one table                                                                    |
| riders, rider_vehicles, rider_documents, rider_locations       | all in `riders`                                                                 | four tables                                                                  |
| deliveries, delivery_assignments, delivery_proofs              | `jobs`, with its drops                                                          | `delivery_trips`, and the three                                              |
| payments, payment_attempts, payment_callbacks                  | `payments`, with the last answer                                                | three tables                                                                 |
| payment_reconciliations                                        | hourly check; **no signed daily statement**                                     | one table                                                                    |
| refunds                                                        | `refunds`                                                                       | `refunds`, `refund_payouts`                                                  |
| financial_accounts, ledger_transactions, ledger_entries        | `ledgerEntries`; accounts are a fixed list                                      | three tables, and `account_snapshots`                                        |
| commission_rules                                               | `commissionRules`                                                               | the same                                                                     |
| business_settlements, rider_payouts                            | `payouts`                                                                       | two tables                                                                   |
| platform_expenses                                              | `ledgerEntries` of type `operating_expense`                                     | one table, beside its ledger row                                             |
| promotions, coupons, referrals                                 | `promotions` holds its code; `promotionUses`, `referrals`                       | the same, apart                                                              |
| notifications                                                  | sent, not kept; `orders.told`                                                   | one table, and `outbox_events`                                               |
| support_tickets, disputes                                      | `tickets`, with a kind                                                          | two tables                                                                   |
| audit_logs, system_settings                                    | `auditLogs`, `configVersions`                                                   | the same                                                                     |

**Added because the rules need them:** one-time codes, sign-in history, uploads, credit and points, counter sales, delivery economics, subsidy
budgets, incidents, advertising and plans. [tables.md](database/tables.md) says what each is for.

Links to staff who signed something, and to `countries`, have no index of their own: those rows are never deleted, and nobody searches by them.

## Indexes that carry a rule

| Rule                                 | Today                                             |
| ------------------------------------ | ------------------------------------------------- |
| A receipt counts once                | `payments.mpesaReceipt` unique                    |
| One prompt at a time for an order    | `payments.orderId` unique while pending           |
| One payout on its way for each payee | `payouts.payeeId` unique while open               |
| The same money is booked once        | `ledgerEntries.key` unique                        |
| A row is reversed once               | `ledgerEntries.reverses` unique                   |
| A rider is on one trip               | `jobs.riderId` unique while accepted or collected |
| The same checkout is one order       | `orders.customerId, clientKey` unique             |

## Changing the database

[`migrate.ts`](../apps/backend/scripts/migrate.ts) holds named steps. Each runs once, is recorded, only adds, and is safe to repeat. `deploy.sh`
takes a backup, migrates, and only then starts the new version, so the old version must be able to live with the change for a moment.
Remove a field in two releases: stop using it, then drop it.

This release needs no step. It adds an index on `orders.status, updatedAt`, which the API builds as it starts.

## Moving to PostgreSQL, if it comes to that

1. Put the rules in `services/` behind functions that don't name Mongoose. Ledger, payments and orders come first.
2. Load `target-schema.sql`. Copy by country: people, shops, products, orders, then money. Ids become UUIDs made from the old ones, so
   copying twice gives the same rows.
3. Compare: every balance, every open order, every payout, to the shilling. `reconcile` must be clean on both.
4. Practise it twice on a restored backup, and time it.
5. Close for the night. Stop the API, copy what changed, compare again, start on PostgreSQL. Keep MongoDB unchanged for a month.

Don't write to both at once: when the two disagree about money, nobody can say which is right.

To check the design, or change it:

```bash
createdb kiosk_design && psql -v ON_ERROR_STOP=1 -d kiosk_design -f documentation/database/target-schema.sql
```

```bash
psql -v ON_ERROR_STOP=1 -d kiosk_design -f documentation/database/target-schema.test.sql
```

```bash
node documentation/database/generate.mjs postgresql://localhost/kiosk_design
```

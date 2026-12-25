# Database design

|                                    |                                                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| Database                           | PostgreSQL 17. Setting up, backup and restore were also tried on 16. Older than 15 isn't supported |
| Tables are written in              | [`apps/backend/src/models`](../apps/backend/src/models), with Drizzle                              |
| Changes to them                    | [`apps/backend/migrations`](../apps/backend/migrations), plain SQL                                 |
| Every column, link, rule and index | [tables.md](database/tables.md): 45 tables, 60 foreign keys                                        |
| Pictures                           | [diagrams/database.md](diagrams/database.md)                                                       |
| Why                                | [ADR 14](ARCHITECTURE_DECISION_RECORDS/0014-postgresql.md)                                         |

## Rules

- **Keys** are 24 characters, made by the API, and roughly in the order of time. People see order numbers such as `K2051`, never keys.
- **Money** is a `bigint` of the smallest unit that counts: shillings, or pesewas in Ghana. No amount is a floating-point number.
- **Rates** are percentages with at most two decimals. The result is rounded once, to a whole unit.
- **Snapshots.** An order keeps the names, prices, rates and address it was placed with. Later changes never reach it.
- **One country.** Every row has one, added in one place, and every query is limited to it.
- **Changes that belong together** are one transaction: an order with its stock and budget; a delivery with its ledger rows.
- **Two people at once.** An update names the state it expects. The second person changes nothing and gets 409. Balances are locked while they are paid out.
  If PostgreSQL stops one of two that collide, KIOSK runs it again from the start.
- **Time** is `timestamptz`. Reports ask PostgreSQL for the day in the shop's own country.

## What isn't a table of its own

Order lines, an order's history and discounts, the drops of a trip, a product's sizes, documents and payment attempts are `jsonb` lists inside their row.
They are always read and written with it. The API checks their shape. **The database doesn't check links inside them**, such as the product of an
order line or the order of a drop, and a report over them is slower than over a table. When one of them needs that, it becomes a table.

`stock_moves.product_id` has no foreign key on purpose: the history outlives a product that is deleted.

## What keeps shops apart

Each shop route takes the business from the staff record, and puts it in every query. `security.test.ts` tries every route with another shop's
ids. The database doesn't do this a second time: row-level security isn't used.

## History that can't change

`ledger_entries`, `audit_logs`, `admin_sign_ins`, `config_versions`, `commission_rules`, `stock_moves`, `credit_moves` and `point_moves` only grow. There are three locks:

1. The code refuses (`appendOnly` in [`database/model.ts`](../apps/backend/src/database/model.ts)).
2. A trigger in the database refuses, whoever asks.
3. The owner of a table could remove its trigger. So the API gets a user of its own, which can't, and which can't change or delete history at all:

```bash
npm run db:role
```

It prints the SQL. How to use it: [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md#database-postgresql). Tried on a test computer: that user could not edit, delete
or empty history, switch triggers off, drop a table or make one, and the API took orders and payments with it.

## Deleting, and how long things are kept

| What                                                                  | How it goes                                              | Kept                                                  |
| --------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Name, email, phone, push address                                      | At once when someone deletes their account               | –                                                     |
| Addresses, documents and their files, order notes and delivery places | By the hourly purge                                      | 30 days after deletion                                |
| Orders, payments, refunds, payouts, ledger                            | Never by the app                                         | 7 years is planned. **An accountant must confirm it** |
| Audit log                                                             | Never by the app                                         | As above                                              |
| Rider's route                                                         | By the hourly purge                                      | 30 days                                               |
| Sign-in history                                                       | By the hourly purge                                      | 7 days, 90 for a success                              |
| Codes, sessions, limits, staff sessions, group baskets                | By themselves                                            | Until they end                                        |
| Errors                                                                | By themselves                                            | 14 days                                               |
| Closed incidents and app start counts                                 | By themselves                                            | 90 days                                               |
| Products, shops, riders, staff                                        | Switched off or marked, because old orders point to them | With the orders                                       |

Nothing yet deletes financial records after the legal period. It isn't needed for years, and should not be automatic.

## From the brief's list to these tables

| Asked for                                                      | Here                                                                              |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| countries                                                      | `countries`, and fixed facts in `countries.ts`                                    |
| regions, cities, neighbourhoods, delivery_zones                | `zones` holds the name, city and county, middle and edges together                |
| users, user_sessions                                           | `accounts`, `sessions`                                                            |
| roles, permissions, user_roles                                 | `role_grants`, `staff`, `admin_users`; what each role may do is in `constants.ts` |
| customers, customer_preferences                                | in `accounts`; preferences are on the phone                                       |
| customer_addresses, customer_favourites                        | `addresses`, `favourites`                                                         |
| businesses, business_branches                                  | `businesses` with `parent_id`                                                     |
| business_documents, business_verifications                     | in `businesses`, `role_grants`                                                    |
| business_staff, business_payout_accounts                       | `staff`; Till in `businesses`                                                     |
| categories                                                     | `categories`; each country's order and visibility in `config_versions`            |
| licences, restricted_goods_history                             | `licences`, `restricted_events` (never changed or removed)                        |
| products, product_variants, product_images, product_attributes | all in `products`; **no attributes**                                              |
| inventory, inventory_movements                                 | `products.stock`, `stock_moves`                                                   |
| carts, cart_items, saved_carts                                 | on the phone; `group_baskets`; **no saved baskets**                               |
| orders, order_items, order_status_history, order_cancellations | all in `orders`                                                                   |
| order_notes                                                    | **no staff notes**                                                                |
| riders, rider_vehicles, rider_documents, rider_locations       | `riders`, and `location_pings`                                                    |
| deliveries, delivery_assignments, delivery_proofs              | `jobs`, with its drops                                                            |
| payments, payment_attempts, payment_callbacks                  | `payments`, with the last answer                                                  |
| payment_reconciliations                                        | hourly check; **no signed daily statement**                                       |
| refunds                                                        | `refunds`                                                                         |
| financial_accounts, ledger_transactions, ledger_entries        | `ledger_entries`; accounts are a fixed list                                       |
| commission_rules                                               | `commission_rules`                                                                |
| business_settlements, rider_payouts                            | `payouts`                                                                         |
| platform_expenses                                              | `ledger_entries` of type `operating_expense`                                      |
| promotions, coupons, referrals                                 | `promotions` holds its code; `promotion_uses`, `referrals`                        |
| notifications                                                  | sent, not kept; `orders.told`                                                     |
| support_tickets, disputes                                      | `tickets`, with a kind                                                            |
| audit_logs, system_settings                                    | `audit_logs`, `config_versions`                                                   |

## Rules the database keeps, whatever the code does

| Rule                                 | How                                                                 |
| ------------------------------------ | ------------------------------------------------------------------- |
| A receipt counts once                | `payments.mpesa_receipt` can't repeat                               |
| One prompt at a time for an order    | `payments.order_id` can't repeat while pending                      |
| One payout on its way for each payee | `payouts.payee_id` can't repeat while open                          |
| The same money is booked once        | `ledger_entries.key` can't repeat                                   |
| A row is reversed once               | `ledger_entries.reverses` can't repeat                              |
| A rider is on one trip               | `jobs.rider_id` can't repeat while accepted or collected            |
| The same checkout is one order       | `orders.customer_id, client_key` can't repeat                       |
| An order adds up                     | `total = subtotal + delivery_fee + service_fee - discount - credit` |
| A payout adds up                     | `net = gross - deductions`, and more than nothing                   |
| A budget isn't overspent             | `promotions.spent <= budget`                                        |
| Nothing is sold that isn't there     | `products.stock >= 0`                                               |
| A ledger row balances                | Each row moves one amount from one account to a different one       |

`db.test.ts` tries to break each kind and must be refused.

## Changing the database

1. Change the table in `src/models`.
2. Write the migration, and read it:

```bash
npm run db:change -- --name what_changed
```

3. `npm run docs:db`, and commit all three together.

On your own computer the API and `npm run seed` run new migrations as they start. On a server `deploy.sh` takes a backup, migrates, and only then starts the
new version, so **the old version must be able to live with the change for a moment**. Add first; remove a column in a later release, when nothing uses it.
Never edit a migration that has run anywhere. The API doesn't start on a database that is behind.

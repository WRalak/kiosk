# Backend modules

The 33 parts of the backend, as they are in the code. One program holds them all ([ADR 3](ARCHITECTURE_DECISION_RECORDS/0003-modular-monolith.md)),
and [`architecture.test.ts`](../apps/backend/test/architecture.test.ts) keeps their boundaries. The [diagram](diagrams/backend-modules.md) shows which way they depend.

## How the parts are laid out

| Folder        | Holds                                               | May use                                 |
| ------------- | --------------------------------------------------- | --------------------------------------- |
| `modules/`    | Routes: who may call, what they send, what they get | services, models                        |
| `services/`   | Rules                                               | other services in one direction, models |
| `models/`     | Records, and rules the database keeps               | –                                       |
| `middleware/` | Session, role, staff and country checks             | services, models                        |

**Events** are function calls after the change is saved, not a message bus. `services/events.ts` turns them into notifications and live
updates, and `services/order-sweep.ts` finds any that were lost. "Produced" and "consumed" below use plain names for them.

Three rules hold for every part, so they aren't repeated: ids come from the session, never from the request; unknown fields are refused; and
every route is tried without a session and with the wrong role in `security.test.ts`. "Needs" for testing a change is the same as the tests
listed: add the new case there, with the failure it guards against.

## Identity

### Authentication and identity

Know who is asking.

|                    |                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Sends and checks codes; makes, swaps and ends sessions; signs staff in with password and authenticator; spots abuse. `services/otp.ts`, `sign-in-guard.ts`, `accounts.ts`, `admin-auth.ts`, `crypto.ts` |
| Depends on         | SMS, audit                                                                                                                                                                                              |
| Tables             | `otp_codes` `sessions` `sign_in_events` `rate_limits` `admin_users` `admin_sessions` `role_access` `approvals`                                                                                          |
| API                | `/v1/auth/*` `/v1/admin/auth/*`                                                                                                                                                                         |
| Who may            | Public, with limits. Staff also need the console's service token                                                                                                                                        |
| Events produced    | Session ended (closes live connections); new-phone notice                                                                                                                                               |
| Events consumed    | Account deleted; staff member switched off                                                                                                                                                              |
| When it goes wrong | SMS fails: the code is removed and the person can ask again. Copied refresh key: the session ends                                                                                                       |
| Tests              | `auth.test.ts`, `sessions.test.ts`, `admin.test.ts`, `security.test.ts`                                                                                                                                 |

### Users and profiles

One account for all three apps.

|                    |                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| Does               | Name, email, language, active role, notification address, deletion and the 30-day purge. `services/purge.ts` |
| Depends on         | Identity                                                                                                     |
| Tables             | `accounts` `role_grants` `uploads`                                                                           |
| API                | `/v1/me` `/v1/me/role` `/v1/me/push`                                                                         |
| Who may            | The person themselves                                                                                        |
| Events produced    | Account deleted                                                                                              |
| Events consumed    | –                                                                                                            |
| When it goes wrong | Deletion with an open order is refused. A purge that stops half-way carries on an hour later                 |
| Tests              | `privacy.test.ts`, `auth.test.ts`                                                                            |

### Customer management

What only customers have.

|                    |                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------- |
| Does               | Addresses, saved shops, credit. Staff can look someone up and give goodwill credit |
| Depends on         | Users, Zones                                                                       |
| Tables             | `addresses` `favourites` `credit_moves`                                            |
| API                | `/v1/customer/addresses` `/v1/customer/favourites` `/v1/admin/customers`           |
| Who may            | The customer; staff with the customers section                                     |
| Events produced    | Credit given (ledger)                                                              |
| Events consumed    | –                                                                                  |
| When it goes wrong | Another person's address answers 404                                               |
| Tests              | `orders.test.ts`, `console.test.ts`                                                |

## Shops

### Business registration

Let a shop or a rider apply, page by page.

|                    |                                                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Saves a draft, says what is missing, files it with a reference, and does the same for changed details. `services/applications.ts`, `registration-record.ts` |
| Depends on         | Users, Files, Zones                                                                                                                                         |
| Tables             | `applications` `application_events` `role_grants` `businesses` `riders` `staff` `uploads` `notices`                                                         |
| API                | `/v1/me/registration/{role}` `/v1/me/notices`; `/v1/me/applications` for older apps                                                                         |
| Who may            | Any signed-in person, for themselves. They get nothing until approved                                                                                       |
| Events produced    | Registration waiting                                                                                                                                        |
| Events consumed    | –                                                                                                                                                           |
| When it goes wrong | What is missing is named field by field. An ID number already in use is refused without saying whose                                                        |
| Tests              | `registration.test.ts`, `roles.test.ts`, `apps.test.ts`                                                                                                     |

### Business verification

Only real shops and riders trade. [REGISTRATION_AND_APPROVAL.md](REGISTRATION_AND_APPROVAL.md) has the whole of it.

|                    |                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Does               | Staff check, ask for more, approve, reject, suspend, close and reopen. `services/applications.ts`, `registration-view.ts` |
| Depends on         | Registration, Files, Audit                                                                                                |
| Tables             | `applications` `application_events` `role_grants` `businesses` `riders`                                                   |
| API                | `/v1/admin/applications` `/v1/admin/documents/{kind}/{id}/link` `/v1/admin/expiring`                                      |
| Who may            | Staff with the power `verify_businesses` or `verify_riders`; never for their own registration                             |
| Events produced    | Applicant told, in the app and by notification or SMS                                                                     |
| Events consumed    | Registration waiting                                                                                                      |
| When it goes wrong | Two people can't decide the same one. A document link lasts minutes and each opening is audited                           |
| Tests              | `registration.test.ts`, `roles.test.ts`, `console.test.ts`                                                                |

### Business branches

One owner, several shops.

|                    |                                                                                   |
| ------------------ | --------------------------------------------------------------------------------- |
| Does               | A branch is a business with a `parentId`: its own stock, staff, Till and approval |
| Depends on         | Registration                                                                      |
| Tables             | `businesses` `staff`                                                              |
| API                | `/v1/business/branches`                                                           |
| Who may            | Owner                                                                             |
| Events produced    | Application waiting                                                               |
| Events consumed    | –                                                                                 |
| When it goes wrong | 5 new branches a day at most                                                      |
| Tests              | `countries.test.ts`                                                               |

### Business staff and permissions

Each person does only their job.

|                    |                                                       |
| ------------------ | ----------------------------------------------------- |
| Does               | Five roles. The record is read on every request       |
| Depends on         | Identity                                              |
| Tables             | `staff`                                               |
| API                | `/v1/business/staff`                                  |
| Who may            | Owner                                                 |
| Events produced    | Person told                                           |
| Events consumed    | –                                                     |
| When it goes wrong | The owner can't be changed or removed from the app    |
| Tests              | `orders.test.ts`, `roles.test.ts`, `security.test.ts` |

## Catalogue

### Categories

Put shops in order.

|                    |                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Kinds of shop and the kinds under them. Staff add, rename, order, hide and mark them as having a minimum age. Commission may follow them |
| Depends on         | Settings                                                                                                                                 |
| Tables             | `categories`, `config_versions`                                                                                                          |
| API                | `/v1/catalog/categories` `/v1/admin/categories`                                                                                          |
| Who may            | Anyone reads; staff with the categories section change                                                                                   |
| Events produced    | –                                                                                                                                        |
| Events consumed    | –                                                                                                                                        |
| When it goes wrong | A kind in use can be hidden but never removed. Pictures come from a fixed set                                                            |
| Tests              | `settings.test.ts` `neighbourhood.test.ts`                                                                                               |

### Goods with a minimum age

Keep alcohol and the like off sale until the law, the place, the shop and the person have each been checked.

|                    |                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Does               | Licences, the rules of each country, who sees these goods, the checks at checkout and at the door                 |
| Depends on         | Settings, categories, orders, storage                                                                             |
| Tables             | `licences`, `restricted_events`, `config_versions`                                                                |
| API                | `/v1/business/licences` `/v1/admin/licences` `/v1/admin/restricted`                                               |
| Who may            | A shop sends its licence. Staff with the `licences` action decide. Only the `restricted` action changes the rules |
| Events produced    | A message to the shop before a licence runs out, and when it does                                                 |
| Events consumed    | –                                                                                                                 |
| When it goes wrong | It fails closed: off, hidden and refused                                                                          |
| Tests              | `neighbourhood.test.ts`                                                                                           |

### Products and variants

What a shop sells.

|                    |                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------- |
| Does               | Up to 2,000 each, with sizes, extras, photos, 18+ and prescription marks. Staff can block one |
| Depends on         | Files, Inventory                                                                              |
| Tables             | `products` `product_reports` `uploads`                                                        |
| API                | `/v1/business/products` `/v1/admin/products`                                                  |
| Who may            | Staff with `products`; staff of KIOSK with the products section                               |
| Events produced    | –                                                                                             |
| Events consumed    | –                                                                                             |
| When it goes wrong | Removing one keeps old orders readable                                                        |
| Tests              | `orders.test.ts`, `console.test.ts`                                                           |

### Inventory

Never sell what isn't there.

|                    |                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Does               | Holds stock when an order is placed, gives it back when it closes, logs each change. `services/stock.ts` is the only writer |
| Depends on         | Products                                                                                                                    |
| Tables             | `products` `stock_moves`                                                                                                    |
| API                | `/v1/business/inventory/{id}/adjust` `/v1/business/inventory/history`                                                       |
| Who may            | Staff with `inventory`                                                                                                      |
| Events produced    | –                                                                                                                           |
| Events consumed    | Order placed, closed; counter sale                                                                                          |
| When it goes wrong | The update itself refuses to go below zero, so two buyers can't share the last one                                          |
| Tests              | `orders.test.ts`, `countries.test.ts`                                                                                       |

### Search and discovery

Find a shop or a thing.

|                    |                                                                        |
| ------------------ | ---------------------------------------------------------------------- |
| Does               | Near, rated, by kind, by name, a page at a time. `services/catalog.ts` |
| Depends on         | Products, Zones                                                        |
| Tables             | `businesses` `products`                                                |
| API                | `/v1/catalog/businesses` `/v1/catalog/products` `/v1/market`           |
| Who may            | Anyone                                                                 |
| Events produced    | –                                                                      |
| Events consumed    | –                                                                      |
| When it goes wrong | Saved pages open without a connection, with a warning                  |
| Tests              | `orders.test.ts`, `foundation.test.ts`                                 |

## Buying

### Shopping cart

Choose before ordering.

|                    |                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| Does               | One shop at a time, on the phone, so it works offline. A shared basket for groups is on the server |
| Depends on         | Search                                                                                             |
| Tables             | `group_baskets`                                                                                    |
| API                | `/v1/customer/groups`                                                                              |
| Who may            | Whoever has the group's code; only its owner orders                                                |
| Events produced    | –                                                                                                  |
| Events consumed    | –                                                                                                  |
| When it goes wrong | A changed price or size is explained at the quote                                                  |
| Tests              | `countries.test.ts` and the customer app's own tests                                               |

### Pricing engine

One answer to "how much?".

|                    |                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Does               | Items, extras, offers, fees, credit, commission. `services/pricing.ts` and `packages/utilities/src/finance.ts`          |
| Depends on         | Products, Promotions, Settings, Zones                                                                                   |
| Tables             | `config_versions` `commission_rules` `promotions`                                                                       |
| API                | `/v1/customer/orders/quote`                                                                                             |
| Who may            | Customers                                                                                                               |
| Events produced    | –                                                                                                                       |
| Events consumed    | –                                                                                                                       |
| When it goes wrong | Money sent by the app is refused as an unknown field. A price that changed since the quote is refused with both amounts |
| Tests              | `orders.test.ts`, `finance.test.ts`, `margin.test.ts`                                                                   |

### Checkout

Turn a basket into one order.

|                    |                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| Does               | Prices again, holds stock, budgets and credit, and writes the order, all in one transaction              |
| Depends on         | Pricing, Inventory, Promotions, Delivery margin                                                          |
| Tables             | `orders` `products` `promotion_uses` `counters`                                                          |
| API                | `/v1/customer/orders`                                                                                    |
| Who may            | Customers, for themselves                                                                                |
| Events produced    | Order placed                                                                                             |
| Events consumed    | –                                                                                                        |
| When it goes wrong | The same `clientKey` gives the same order. A shop that closed, or a delivery nobody pays for, is refused |
| Tests              | `orders.test.ts`, `margin.test.ts`                                                                       |

## Orders

### Order management

Move an order along, one step at a time.

|                    |                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | `moveOrder()` is the only code that changes a status, and `closeOrder()` gives back stock, credit and money. `services/orders.ts`, `order-sweep.ts` |
| Depends on         | Inventory, Settlement, Delivery                                                                                                                     |
| Tables             | `orders`                                                                                                                                            |
| API                | `/v1/customer/orders/{id}` `/v1/business/orders/{id}/status` `/v1/admin/orders/{id}/cancel`                                                         |
| Who may            | Its customer; staff of its shop with `orders`; its rider; KIOSK staff with the orders section                                                       |
| Events produced    | Order changed                                                                                                                                       |
| Events consumed    | Payment confirmed; trip accepted, collected, finished                                                                                               |
| When it goes wrong | Two people at once: the second gets 409. News lost in a crash is sent by the sweeper                                                                |
| Tests              | `orders.test.ts`, `order-sweep.test.ts`                                                                                                             |

## Payments

### Payment processing

Ask for money.

|                    |                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Does               | M-Pesa through Daraja; Airtel, MTN and Paystack through one `Gateway` shape. `services/payments.ts`, `mpesa.ts`, `gateways.ts` |
| Depends on         | Orders, Ledger                                                                                                                 |
| Tables             | `payments`                                                                                                                     |
| API                | `/v1/payments/start` `/v1/payments/{orderId}/status` `/v1/rider/cash-in`                                                       |
| Who may            | The order's customer; the rider for their own cash                                                                             |
| Events produced    | Payment confirmed or failed                                                                                                    |
| Events consumed    | Order placed                                                                                                                   |
| When it goes wrong | No answer: the payment is on record and followed up. Two taps: one prompt                                                      |
| Tests              | `payments.test.ts`, `countries.test.ts`                                                                                        |

### Payment callbacks and reconciliation

Believe only what is checked.

|                    |                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Callbacks lead to a question; a sweeper asks about what is still open; the hourly check compares payments with the ledger. `services/reconcile.ts` |
| Depends on         | Payments, Ledger                                                                                                                                   |
| Tables             | `payments` `ledger_entries`                                                                                                                        |
| API                | `/v1/payments/mpesa/callback/{secret}` `/v1/payments/hooks/{provider}/{country}/{secret}` `/v1/admin/transactions/{id}/check`                      |
| Who may            | Whoever knows the secret address, which only starts a check; finance staff                                                                         |
| Events produced    | Payment confirmed                                                                                                                                  |
| Events consumed    | Provider's message                                                                                                                                 |
| When it goes wrong | Repeated, forged, late and lost messages: each has a test. **Comparing a day with the provider's statement is still done by a person**             |
| Tests              | `payments.test.ts`, `countries.test.ts`, `ops.test.ts`                                                                                             |

## Delivery

### Delivery management

Carry a trip from shop to door.

|                    |                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Trips of up to three drops, arrival, collection, PIN, photo, failure. `services/jobs.ts`                                            |
| Depends on         | Orders, Settings, Ledger                                                                                                            |
| Tables             | `jobs` `orders`                                                                                                                     |
| API                | `/v1/rider/jobs/{id}/pickup` `/v1/rider/drops/{orderId}/confirm` `/v1/rider/drops/{orderId}/photo` `/v1/rider/drops/{orderId}/fail` |
| Who may            | The rider who has the trip                                                                                                          |
| Events produced    | Order changed; trip finished                                                                                                        |
| Events consumed    | Order ready, order cancelled                                                                                                        |
| When it goes wrong | Five wrong PINs: only a photo works, and staff look at it                                                                           |
| Tests              | `delivery.test.ts`                                                                                                                  |

### Rider management

Who rides.

|                    |                                                                                |
| ------------------ | ------------------------------------------------------------------------------ |
| Does               | Application, vehicle, documents, suspension, emergency contact, SOS, cash held |
| Depends on         | Registration, Verification                                                     |
| Tables             | `riders` `role_grants` `tickets`                                               |
| API                | `/v1/rider/me` `/v1/rider/status` `/v1/rider/sos` `/v1/admin/riders`           |
| Who may            | The rider; staff with the riders section                                       |
| Events produced    | SOS (critical alert)                                                           |
| Events consumed    | –                                                                              |
| When it goes wrong | A suspended rider can finish what they carry and take nothing new              |
| Tests              | `delivery.test.ts`, `countries.test.ts`                                        |

### Dispatch and assignment

Find a rider.

|                    |                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| Does               | Offers to those near, first to accept has it, hand back, and staff can take it back. `services/jobs.ts`      |
| Depends on         | Rider management, Zones                                                                                      |
| Tables             | `jobs` `riders`                                                                                              |
| API                | `/v1/rider/jobs` `/v1/rider/jobs/{id}/accept` `/v1/rider/jobs/{id}/release` `/v1/admin/orders/{id}/unassign` |
| Who may            | Online riders; staff with the `dispatch` power                                                               |
| Events produced    | Trip offered, accepted, handed back                                                                          |
| Events consumed    | Order ready                                                                                                  |
| When it goes wrong | Nobody in 15 minutes: warning. Not collected in 45: critical alert                                           |
| Tests              | `delivery.test.ts`, `ops.test.ts`                                                                            |

### Location tracking

See the rider coming.

|                    |                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Positions by socket or request, only while online; shared only with the order's own people, only until it ends. `services/tracking.ts`              |
| Depends on         | Dispatch, Identity                                                                                                                                  |
| Tables             | `riders` `location_pings`                                                                                                                           |
| API                | `/v1/rider/location` `/v1/tracking/{orderId}`                                                                                                       |
| Who may            | The rider sends; that order's customer and shop, and staff with a live ticket, see                                                                  |
| Events produced    | Position                                                                                                                                            |
| Events consumed    | Order changed; session ended                                                                                                                        |
| When it goes wrong | Without a socket the app asks instead. Impossible jumps are noted. **A believable faked route isn't detected**: what guards the delivery is the PIN |
| Tests              | `delivery.test.ts`, `privacy.test.ts`                                                                                                               |

## Money

### Financial ledger

What KIOSK holds, owes and earned.

|                    |                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------- |
| Does               | Only adds rows. Each has a unique key. `services/ledger.ts` is the only writer          |
| Depends on         | –                                                                                       |
| Tables             | `ledger_entries`                                                                        |
| API                | `/v1/admin/ledger` `/v1/admin/ledger/{id}/reverse` `/v1/admin/expenses`                 |
| Who may            | Finance, super admin                                                                    |
| Events produced    | –                                                                                       |
| Events consumed    | Payment, delivery, refund, payout, reward                                               |
| When it goes wrong | A repeat is refused by the key. Edits are refused by the model and by the database role |
| Tests              | `finance.test.ts`, `architecture.test.ts`                                               |

### Merchant settlements

Pay shops.

|                    |                                                                            |
| ------------------ | -------------------------------------------------------------------------- |
| Does               | Weekly batch, a person approves, B2B to their Till. `services/payouts.ts`  |
| Depends on         | Ledger, Payments                                                           |
| Tables             | `payouts` `businesses`                                                     |
| API                | `/v1/business/settlements` `/v1/admin/payouts` `/v1/admin/payouts/approve` |
| Who may            | Finance, super admin approve; the shop sees its own                        |
| Events produced    | Shop told                                                                  |
| Events consumed    | Timed work, Monday 09:00                                                   |
| When it goes wrong | No clear answer: `unknown`, never sent again by the system                 |
| Tests              | `finance.test.ts`                                                          |

### Rider payouts

Pay riders.

|                    |                                                                    |
| ------------------ | ------------------------------------------------------------------ |
| Does               | Daily batch or on request, less cash they hold, B2C to their phone |
| Depends on         | Ledger, Payments                                                   |
| Tables             | `payouts` `riders`                                                 |
| API                | `/v1/rider/payouts` `/v1/rider/earnings`                           |
| Who may            | The rider asks; finance approves                                   |
| Events produced    | Rider told                                                         |
| Events consumed    | Timed work, daily 21:00                                            |
| When it goes wrong | As above                                                           |
| Tests              | `finance.test.ts`                                                  |

### Refunds and disputes

Put things right.

|                    |                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Does               | A customer asks, the shop answers, staff decide who bears it. `services/settle.ts`                        |
| Depends on         | Orders, Ledger, Payouts                                                                                   |
| Tables             | `refunds` `tickets`                                                                                       |
| API                | `/v1/customer/refunds` `/v1/business/refunds/{id}` `/v1/admin/refunds/{id}/decision` `/v1/admin/disputes` |
| Who may            | Finance, operations, super admin decide. Support can only look                                            |
| Events produced    | Customer told; payout made                                                                                |
| Events consumed    | Order closed after payment; money for a closed order                                                      |
| When it goes wrong | Never more than was paid, counting earlier refunds                                                        |
| Tests              | `finance.test.ts`, `payments.test.ts`                                                                     |

### Disputes and appeals

|            |                                                                                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does       | Opens a dispute about somebody's own order, hears the other side, keeps what was sent, decides, and takes appeals. `services/disputes.ts`, `evidence.ts`, `cases.ts` |
| Depends on | Orders, Files, Refunds, Audit                                                                                                                                        |
| Tables     | `tickets` `ticket_events` `ticket_files` `order_events`                                                                                                              |
| API        | `/v1/me/standing` `/v1/me/appeals` `/v1/me/disputes` `/v1/admin/disputes/{id}/evidence` `/v1/admin/disputes/{id}/decide`                                             |
| Who may    | The customer, shop or rider of the order; staff with the section Disputes. Nobody decides an appeal against themselves                                               |
| Tests      | `trust.test.ts`, `console.test.ts`                                                                                                                                   |

### Warning signs

|            |                                                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does       | Counts what really happened every hour, scores it, says why, and asks a person to look. Changes nothing for anyone. `services/risk.ts`, `order-record.ts`, `prices.ts` |
| Depends on | Orders, Payments, Refunds, Disputes, Tracking, Audit                                                                                                                   |
| Tables     | `risk_assessments` `risk_events` `price_changes` `order_events`                                                                                                        |
| API        | `/v1/admin/assessments` `/v1/admin/assessments/{id}`                                                                                                                   |
| Who may    | Staff with the section Safety read, and those with the power `safety` write what they found. Signs about staff need the power `staff`                                  |
| Tests      | `trust.test.ts`                                                                                                                                                        |

## Growth

### Promotions and coupons

Offers that can't overspend.

|                    |                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| Does               | Percent, amount, buy one get one, deals, free delivery. Budgets are held at checkout                            |
| Depends on         | Pricing                                                                                                         |
| Tables             | `promotions` `promotion_uses`                                                                                   |
| API                | `/v1/business/promotions` `/v1/admin/promotions`                                                                |
| Who may            | Staff with `promotions`; KIOSK staff with that section                                                          |
| Events produced    | –                                                                                                               |
| Events consumed    | Order placed, closed                                                                                            |
| When it goes wrong | The budget is part of the update, so it can't be passed. A first-order code works once for a phone number, ever |
| Tests              | `orders.test.ts`, `finance.test.ts`                                                                             |

### Referral programme

Bring a friend.

|                    |                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Does               | Credit for both after the friend's first delivery. Shared phones are held for a person. `services/rewards.ts` |
| Depends on         | Orders, Ledger                                                                                                |
| Tables             | `referrals` `credit_moves` `point_lots` `point_moves`                                                         |
| API                | `/v1/customer/rewards/referral` `/v1/admin/referrals/{id}`                                                    |
| Who may            | Customers; finance and operations decide the held ones                                                        |
| Events produced    | Credit given                                                                                                  |
| Events consumed    | Order delivered                                                                                               |
| When it goes wrong | One for each phone number, ever                                                                               |
| Tests              | `finance.test.ts`                                                                                             |

### Notifications

Tell people once.

|                    |                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Push first, SMS when it matters or push can't arrive. `services/events.ts`, `notify.ts`, `sms.ts`                                       |
| Depends on         | Identity                                                                                                                                |
| Tables             | `sessions` `orders`                                                                                                                     |
| API                | `/v1/me/push`                                                                                                                           |
| Who may            | –                                                                                                                                       |
| Events produced    | –                                                                                                                                       |
| Events consumed    | Order changed, order placed, payment confirmed, payout made, SOS                                                                        |
| When it goes wrong | Kept on the order as `told`, so it isn't sent twice, and is sent later if the server stopped. **There is no list of old notifications** |
| Tests              | `order-sweep.test.ts`, `sessions.test.ts`, `apps.test.ts`                                                                               |

## Running it

### Customer support

Answer people.

|                    |                                                           |
| ------------------ | --------------------------------------------------------- |
| Does               | Questions and SOS from every app, answered in the console |
| Depends on         | Identity                                                  |
| Tables             | `tickets`                                                 |
| API                | `/v1/me/support` `/v1/admin/support`                      |
| Who may            | The person; staff with the support section                |
| Events produced    | Person told                                               |
| Events consumed    | –                                                         |
| When it goes wrong | 10 an hour for each person                                |
| Tests              | `console.test.ts`                                         |

### Analytics and reporting

Say how it is going.

|                    |                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| Does               | Reports read the ledger, so each figure can be traced. CSV. `services/reports.ts`, `finance.ts` |
| Depends on         | Ledger, Orders                                                                                  |
| Tables             | `ledger_entries` `orders` `app_starts`                                                          |
| API                | `/v1/admin/overview` `/v1/admin/reports/{key}` `/v1/business/finance`                           |
| Who may            | Staff with the reports section; a shop sees its own                                             |
| Events produced    | –                                                                                               |
| Events consumed    | –                                                                                               |
| When it goes wrong | Long ranges read many rows: P2 in the roadmap                                                   |
| Tests              | `finance.test.ts`, `console.test.ts`                                                            |

### Administration

Run KIOSK without a developer.

|                    |                                                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does               | The staff, their invitations, roles, sessions and sign-ins. Large changes by two people. See [ADMIN_CONSOLE.md](ADMIN_CONSOLE.md)                                                  |
| Depends on         | All                                                                                                                                                                                |
| Tables             | `admin_users` `admin_roles` `admin_invitations` `admin_resets` `admin_sessions` `admin_sign_ins` `role_access` `approvals`                                                         |
| API                | `/v1/admin/me` `/v1/admin/team` `/v1/admin/staff` `/v1/admin/invitations` `/v1/admin/roles` `/v1/admin/permissions` `/v1/admin/sessions` `/v1/admin/sign-ins` `/v1/admin/requests` |
| Who may            | `role_access`, starting from `ADMIN_ACCESS` and `ADMIN_POWERS`, checked by the API                                                                                                 |
| Events produced    | –                                                                                                                                                                                  |
| Events consumed    | –                                                                                                                                                                                  |
| When it goes wrong | A refused page is a real 403 and is audited                                                                                                                                        |
| Tests              | `team.test.ts`, `console.test.ts`, `admin.test.ts`, `roles.test.ts`, `control.test.ts`                                                                                             |

### Country configuration

One backend, many markets.

|                    |                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Does               | Fixed facts in code, everything else in versioned settings; opening needs five signatures. `services/config.ts`, `countries.ts` |
| Depends on         | –                                                                                                                               |
| Tables             | `countries` `config_versions` `zones`                                                                                           |
| API                | `/v1/admin/settings/{key}` `/v1/admin/countries/check` `/v1/admin/countries/open`                                               |
| Who may            | Super admin                                                                                                                     |
| Events produced    | –                                                                                                                               |
| Events consumed    | –                                                                                                                               |
| When it goes wrong | A setting starts at a time and never changes orders already placed                                                              |
| Tests              | `countries.test.ts`, `settings.test.ts`                                                                                         |

### Audit logging

Who did what.

|                    |                                                                     |
| ------------------ | ------------------------------------------------------------------- |
| Does               | One row for each staff action and each refusal. `services/audit.ts` |
| Depends on         | –                                                                   |
| Tables             | `audit_logs`                                                        |
| API                | `/v1/admin/audit`                                                   |
| Who may            | Staff with the compliance section. Nobody can change it             |
| Events produced    | –                                                                   |
| Events consumed    | Every staff action                                                  |
| When it goes wrong | A change and its row are saved together or not at all               |
| Tests              | `roles.test.ts`, `admin.test.ts`, `architecture.test.ts`            |

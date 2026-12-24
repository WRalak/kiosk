# The financial ledger

[See an order's money drawn](diagrams/ledger-flow.md). The code: [`models/finance.ts`](../apps/backend/src/models/finance.ts),
[`services/ledger.ts`](../apps/backend/src/services/ledger.ts), [`services/settle.ts`](../apps/backend/src/services/settle.ts).

## A row

| Field                                           | Meaning                                                                                |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `_id`                                           | Its id                                                                                 |
| `key`                                           | What happened, such as `sale:<order>`. Unique, so the same thing can't be booked twice |
| `type`                                          | One of 20, such as `commission` or `payout`                                            |
| `debit`, `credit`                               | Two accounts. Both sides are in one row, so a row always balances                      |
| `amount`, `currency`                            | A whole number above zero                                                              |
| `orderId`, `businessId`, `riderId`, `accountId` | Who and what it is about                                                               |
| `reference`                                     | The order number, receipt or note a person can search for                              |
| `status`                                        | Always `posted`. A row isn't written until it is true                                  |
| `at`, `actor`                                   | When, and who: a staff email or `system:<process>`                                     |
| `reverses`                                      | The row this one undoes. Unique, so it happens once                                    |
| `simulated`                                     | Test money, left out of reports and payouts                                            |

The 28 accounts, and what each means, are in [FINANCE.md](FINANCE.md#the-ledger). Each country has its own books: a balance is
always worked out inside one country, so two currencies are never added.

## What is booked, and when

Example at launch prices: goods 800, delivery 80, service fee 15, commission 5%, rider pay 90, paid by M-Pesa.

| When                          | Row                | Debit                   | Credit                | Amount |
| ----------------------------- | ------------------ | ----------------------- | --------------------- | ------ |
| The provider confirms         | `customer_payment` | `mpesa`                 | `customer_deposits`   | 895    |
| Delivered                     | `customer_payment` | `customer_deposits`     | `order_clearing`      | 895    |
|                               | `sale`             | `order_clearing`        | `business_payable`    | 800    |
|                               | `commission`       | `business_payable`      | `commission_revenue`  | 40     |
|                               | `delivery_fee`     | `order_clearing`        | `delivery_revenue`    | 80     |
|                               | `service_fee`      | `order_clearing`        | `service_fee_revenue` | 15     |
| The trip ends                 | `rider_earning`    | `rider_cost`            | `rider_payable`       | 90     |
|                               | `delivery_subsidy` | `delivery_subsidy_cost` | `rider_cost`          | 10     |
| The shop's payout is approved | `payout`           | `business_payable`      | `payouts_in_transit`  | 760    |
| Safaricom confirms it         | `payout`           | `payouts_in_transit`    | `mpesa`               | 760    |

With cash on delivery, the first row is missing. The money starts in `rider_cash`, and the rider owes it until they bring it, send it, or have it
taken off their pay. Cash that a shop's own staff take stays with the shop, and comes off what KIOSK owes it.

Refunds go through `refunds_payable`. The shop gives back its price and KIOSK its commission, or KIOSK bears all of it in `refund_loss`.

## What it promises

| Promise                                | How it is kept                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rows never change                      | The model refuses. So does the database user from `npm run db:role`                                                                                    |
| Nothing is booked twice                | The unique `key`                                                                                                                                       |
| All of it or none                      | Rows are written in the transaction that makes them true. `post()` can't be called outside one                                                         |
| One writer                             | Only `services/ledger.ts`: `architecture.test.ts`                                                                                                      |
| Two payouts can't use the same balance | `lockPayee` makes the second wait, then see what is left                                                                                               |
| Mistakes are undone, not erased        | One reversing row, by finance staff, with a reason. Only for rows that stand alone, such as an expense: undoing half a sale would leave the rest wrong |
| Someone notices                        | Each hour `services/reconcile.ts` compares the books with orders, payments, refunds, payouts and cash held. It changes nothing; it alerts              |

Balances are sums over the rows, never a number kept somewhere else. `riders.cashInHand` is the one exception, for speed. It changes in the same transaction,
and the hourly check compares it.

## How it will grow

A balance adds up every row of a shop, which is quick for years. The balance of **all** accounts, for the hourly check and the Ledger page, reads
everything. At about a million rows (some 120,000 orders) it needs daily totals: a stored sum for each account and day, and only today's rows added
to it. The design is ready as `account_snapshots` in [target-schema.sql](database/target-schema.sql). It is P2 in the
[roadmap](SYSTEM_DESIGN_DOCUMENT.md#what-to-do-in-what-order).

The relational design writes a header and lines instead of pairs. There, the database itself checks at the end of each transaction that debits equal
credits, that all lines share one currency, and that nothing is changed.
